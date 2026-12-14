/**
 * Cloudflare Workers Backend for Crime Avoidance Game (犯罪回避ゲーム)
 *
 * 徹底した「情報の非対称性」管理:
 * - プレイ中は相手の現在位置をAPIレベルで完全に隠蔽
 * - ゲーム開始直後の初期確認時間およびゲーム終了後の振り返り時のみ開示
 */

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname;

        const corsHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Player-Id',
        };

        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders });
        }

        try {
            if (path === '/api/room/create' && request.method === 'POST') {
                return await handleCreateRoom(request, env, corsHeaders);
            }
            if (path === '/api/room/join' && request.method === 'POST') {
                return await handleJoinRoom(request, env, corsHeaders);
            }
            if (path === '/api/room/leave' && request.method === 'POST') {
                return await handleLeaveRoom(request, env, corsHeaders);
            }
            if (path === '/api/room/start' && request.method === 'POST') {
                return await handleStartGame(request, env, corsHeaders);
            }
            if (path === '/api/game/state' && request.method === 'GET') {
                return await handleGetGameState(request, env, corsHeaders, url);
            }
            if (path === '/api/game/turn-action' && request.method === 'POST') {
                return await handleTurnAction(request, env, corsHeaders);
            }
            if (path === '/api/chat/send' && request.method === 'POST') {
                return await handleSendChat(request, env, corsHeaders);
            }
            if (path === '/api/game/block' && request.method === 'POST') {
                return await handleBlock(request, env, corsHeaders);
            }
            if (path === '/api/game/abandon' && request.method === 'POST') {
                return await handleAbandonGame(request, env, corsHeaders);
            }
            if (path === '/api/game/review' && request.method === 'GET') {
                return await handleGetReview(request, env, corsHeaders, url);
            }

            return jsonResponse({ error: 'Endpoint not found' }, corsHeaders, 404);
        } catch (err) {
            console.error(err);
            return jsonResponse({ error: err.message || 'Internal Server Error' }, corsHeaders, 500);
        }
    }
};

function jsonResponse(data, headers, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...headers, 'Content-Type': 'application/json' },
    });
}

// 制限時間: 15分
const TIME_LIMIT_SEC = 900;
// 古いルームの保持期限: 24時間
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_NAME_LEN = 24;
const MAX_CHAT_LEN = 100;
const CHAT_FETCH_LIMIT = 200;

const MAP_CONFIGS = {
    '3x3': {
        size: 4,
        minDist: 3,
        victimGoalMin: 3,
        victimGoalMax: 5,
        criminalGoalMin: 2,
        vcMin: 3,
        maxTurns: 12,
        goalNode: 'node_3_3',
        blocked: [
            ['node_1_0', 'node_2_0'],
            ['node_1_2', 'node_2_2'],
        ],
    },
    '4x4': {
        size: 5,
        minDist: 4,
        victimGoalMin: 4,
        victimGoalMax: 6,
        criminalGoalMin: 3,
        vcMin: 4,
        maxTurns: 16,
        goalNode: 'node_4_4',
        blocked: [
            ['node_2_1', 'node_2_2'],
            ['node_3_2', 'node_3_3'],
        ],
    },
    '5x5': {
        size: 6,
        minDist: 5,
        victimGoalMin: 5,
        victimGoalMax: 8,
        criminalGoalMin: 3,
        vcMin: 5,
        maxTurns: 20,
        goalNode: 'node_5_5',
        blocked: [
            ['node_2_2', 'node_3_2'],
            ['node_4_3', 'node_4_4'],
            ['node_1_4', 'node_2_4'],
        ],
    },
};

function normalizeMapType(mapType) {
    return MAP_CONFIGS[mapType] ? mapType : '3x3';
}

function normalizeMapTheme(mapTheme) {
    return mapTheme === 'night_town' || mapTheme === 'night' ? 'night_town' : 'residential';
}

function normalizeRoomId(raw) {
    if (raw == null) return '';
    return String(raw)
        .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
        .replace(/[^0-9]/g, '')
        .trim();
}

function sanitizeName(raw, fallback) {
    const trimmed = typeof raw === 'string' ? raw.trim().slice(0, MAX_NAME_LEN) : '';
    return trimmed || fallback;
}

function getEdgeKey(u, v) {
    return u < v ? `${u}--${v}` : `${v}--${u}`;
}

function getBlockedSet(mapType) {
    const cfg = MAP_CONFIGS[normalizeMapType(mapType)];
    return new Set(cfg.blocked.map(([u, v]) => getEdgeKey(u, v)));
}

function parseNodeId(nodeId, size) {
    if (typeof nodeId !== 'string') return null;
    const m = /^node_(\d+)_(\d+)$/.exec(nodeId);
    if (!m) return null;
    const x = Number(m[1]);
    const y = Number(m[2]);
    if (x < 0 || x >= size || y < 0 || y >= size) return null;
    return { x, y };
}

function getValidMoves(mapType, nodeId) {
    const cfg = MAP_CONFIGS[normalizeMapType(mapType)];
    const pos = parseNodeId(nodeId, cfg.size);
    if (!pos) return [];
    const blocked = getBlockedSet(mapType);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const moves = [];
    for (const [dx, dy] of dirs) {
        const nx = pos.x + dx;
        const ny = pos.y + dy;
        if (nx < 0 || nx >= cfg.size || ny < 0 || ny >= cfg.size) continue;
        const nextId = `node_${nx}_${ny}`;
        if (!blocked.has(getEdgeKey(nodeId, nextId))) {
            moves.push(nextId);
        }
    }
    return moves;
}

function isValidMove(mapType, fromNode, toNode) {
    if (typeof toNode !== 'string' || fromNode === toNode) return false;
    return getValidMoves(mapType, fromNode).includes(toNode);
}

function allNodes(size) {
    const all = [];
    for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
            all.push(`node_${x}_${y}`);
        }
    }
    return all;
}

function bfsDistances(mapType, startNode) {
    const dist = { [startNode]: 0 };
    const queue = [startNode];
    let head = 0;
    while (head < queue.length) {
        const curr = queue[head++];
        const nextDist = dist[curr] + 1;
        for (const nb of getValidMoves(mapType, curr)) {
            if (dist[nb] === undefined) {
                dist[nb] = nextDist;
                queue.push(nb);
            }
        }
    }
    return dist;
}

function randPick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

// ゴール・被害者・犯罪者の3点を実道路距離バランス条件で同時抽選
// 全交差点から均等にゴールを選び、ゴール前湧き・距離偏り・最短線上通せんぼを排除する
function pickBalancedSetup(mapType) {
    const normType = normalizeMapType(mapType);
    const cfg = MAP_CONFIGS[normType];
    const nodes = allNodes(cfg.size);
    const distCache = {};
    for (const n of nodes) {
        distCache[n] = bfsDistances(normType, n);
    }

    const collectByGoal = (filterFn) => {
        const byGoal = new Map();
        for (const goal of nodes) {
            const pairs = [];
            for (const victim of nodes) {
                if (victim === goal) continue;
                const dVG = distCache[victim][goal];
                if (dVG === undefined) continue;
                for (const criminal of nodes) {
                    if (criminal === goal || criminal === victim) continue;
                    const dCG = distCache[criminal][goal];
                    const dVC = distCache[victim][criminal];
                    if (dCG === undefined || dVC === undefined) continue;
                    if (filterFn(dVG, dCG, dVC)) {
                        pairs.push({ victim, criminal });
                    }
                }
            }
            if (pairs.length > 0) {
                byGoal.set(goal, pairs);
            }
        }
        return byGoal;
    };

    // Tier 1: 加害者がゴールに1〜3マス近い均衡配置を 75% / 20% / 5% で抽選
    const r = Math.random();
    const preferredDiffs = r < 0.75 ? [1, 2, 3] : (r < 0.95 ? [2, 1, 3] : [3, 2, 1]);

    let byGoal = new Map();
    for (const diff of preferredDiffs) {
        byGoal = collectByGoal((dVG, dCG, dVC) => (
            dVG >= cfg.victimGoalMin &&
            dVG <= cfg.victimGoalMax &&
            dCG >= cfg.criminalGoalMin &&
            (dVG - dCG) === diff &&
            dVC >= cfg.vcMin &&
            dVC + dCG > dVG
        ));
        if (byGoal.size > 0) break;
    }

    // Tier 2: 段階緩和フォールバック
    if (byGoal.size === 0) {
        byGoal = collectByGoal((dVG, dCG, dVC) => (
            dVG >= Math.max(2, cfg.victimGoalMin - 1) &&
            dCG >= Math.max(1, cfg.criminalGoalMin - 1) &&
            (dVG - dCG) >= 1 &&
            (dVG - dCG) <= 3 &&
            dVC >= Math.max(2, cfg.vcMin - 1)
        ));
    }

    if (byGoal.size > 0) {
        const goalKeys = Array.from(byGoal.keys());
        const goal = randPick(goalKeys);
        const pair = randPick(byGoal.get(goal));
        return { goal, victim: pair.victim, criminal: pair.criminal };
    }

    const goal = randPick(nodes);
    const rem1 = nodes.filter(n => n !== goal);
    const victim = randPick(rem1);
    const criminal = randPick(rem1.filter(n => n !== victim));
    return { goal, victim, criminal };
}

// 待機ロビー用: 既存ホスト位置に対して暫定のパートナー位置を選出
function pickPartnerStart(mapType, goalNode, hostRole, hostNode) {
    const normType = normalizeMapType(mapType);
    const cfg = MAP_CONFIGS[normType];
    const nodes = allNodes(cfg.size).filter(n => n !== goalNode && n !== hostNode);
    const fromHost = bfsDistances(normType, hostNode);
    const fromGoal = bfsDistances(normType, goalNode);
    const hostGoalDist = fromGoal[hostNode] ?? cfg.victimGoalMin;

    const strict = nodes.filter(n => {
        const dVC = fromHost[n];
        const dG = fromGoal[n];
        if (dVC === undefined || dG === undefined) return false;
        if (dVC < cfg.vcMin) return false;
        if (Math.abs(dG - hostGoalDist) > 1) return false;
        if (hostRole === 'criminal') {
            return dG >= cfg.victimGoalMin && dG <= cfg.victimGoalMax && dVC + hostGoalDist > dG;
        }
        return dG >= cfg.criminalGoalMin && dVC + dG > hostGoalDist;
    });
    if (strict.length > 0) return randPick(strict);

    for (let d = cfg.minDist; d >= 1; d--) {
        const cands = nodes.filter(n => (fromHost[n] ?? 0) >= d && (fromGoal[n] ?? 0) >= 2);
        if (cands.length > 0) return randPick(cands);
    }
    return randPick(nodes);
}

// 期限切れの古いルームを削除
async function cleanupOldRooms(db, now) {
    try {
        const threshold = now - ROOM_TTL_MS;
        const stale = await db.prepare(`
            SELECT id FROM rooms
            WHERE (status = 'finished' AND COALESCE(ended_at, created_at) < ?)
               OR (created_at < ?)
            LIMIT 50
        `).bind(threshold, threshold).all();

        const ids = (stale.results || []).map(r => r.id);
        if (ids.length === 0) return;

        const stmts = [];
        for (const id of ids) {
            stmts.push(db.prepare('DELETE FROM moves WHERE room_id = ?').bind(id));
            stmts.push(db.prepare('DELETE FROM messages WHERE room_id = ?').bind(id));
            stmts.push(db.prepare('DELETE FROM players WHERE room_id = ?').bind(id));
            stmts.push(db.prepare('DELETE FROM rooms WHERE id = ?').bind(id));
        }
        await db.batch(stmts);
    } catch (e) {
        console.error('cleanupOldRooms error:', e);
    }
}

async function deleteRoomCompletely(db, roomId) {
    await db.batch([
        db.prepare('DELETE FROM moves WHERE room_id = ?').bind(roomId),
        db.prepare('DELETE FROM messages WHERE room_id = ?').bind(roomId),
        db.prepare('DELETE FROM players WHERE room_id = ?').bind(roomId),
        db.prepare('DELETE FROM rooms WHERE id = ?').bind(roomId),
    ]);
}

// ルーム作成
async function handleCreateRoom(request, env, headers) {
    const body = await request.json();
    const mapType = normalizeMapType(body.mapType);
    const mapTheme = normalizeMapTheme(body.mapTheme);
    const isAiMode = !!body.isAiMode;
    const hostName = sanitizeName(body.hostName, 'ホスト');
    const hostRole = body.preferredRole === 'criminal' ? 'criminal' : 'victim';
    const guestRole = hostRole === 'criminal' ? 'victim' : 'criminal';

    const cfg = MAP_CONFIGS[mapType];
    const maxTurns = cfg.maxTurns;
    const setup = pickBalancedSetup(mapType);
    const victimGoal = setup.goal;
    const hostStartNode = hostRole === 'victim' ? setup.victim : setup.criminal;

    const db = env.DB;
    const now = Date.now();
    await cleanupOldRooms(db, now);

    const playerId = 'p_' + Math.random().toString(36).substring(2, 10);
    const initialStatus = isAiMode ? 'playing' : 'waiting';
    const startedAt = isAiMode ? now : null;

    // 4桁ルームIDを重複回避しつつ発行
    let roomId = null;
    for (let attempt = 0; attempt < 25; attempt++) {
        const candidate = Math.floor(1000 + Math.random() * 9000).toString();
        const exists = await db.prepare('SELECT id FROM rooms WHERE id = ?').bind(candidate).first();
        if (exists) continue;
        try {
            await db.prepare(`
                INSERT INTO rooms (id, status, map_type, map_theme, time_limit, max_turns, victim_goal_node, is_ai_mode, created_at, started_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(candidate, initialStatus, mapType, mapTheme, TIME_LIMIT_SEC, maxTurns, victimGoal, isAiMode ? 1 : 0, now, startedAt).run();
            roomId = candidate;
            break;
        } catch (err) {
            if (!String(err.message || '').includes('UNIQUE')) {
                throw err;
            }
        }
    }

    if (!roomId) {
        return jsonResponse({ error: '空きルーム番号の確保に失敗しました。少し待ってから再試行してください' }, headers, 503);
    }

    const stmts = [
        db.prepare(`
            INSERT INTO players (id, room_id, role, name, current_node, last_seen_at, joined_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(playerId, roomId, hostRole, hostName, hostStartNode, now, now),
    ];

    if (isAiMode) {
        const aiId = `ai_${roomId}`;
        const aiRole = guestRole;
        const aiStartNode = aiRole === 'victim' ? setup.victim : setup.criminal;
        stmts.push(
            db.prepare(`
                INSERT INTO players (id, room_id, role, name, current_node, last_seen_at, joined_at)
                VALUES (?, ?, ?, 'AI対戦者', ?, ?, ?)
            `).bind(aiId, roomId, aiRole, aiStartNode, now, now + 1),
            db.prepare(`
                INSERT INTO moves (room_id, player_id, role, turn, from_node, to_node, timestamp, elapsed_seconds)
                VALUES (?, ?, ?, 0, ?, ?, ?, 0)
            `).bind(roomId, playerId, hostRole, hostStartNode, hostStartNode, now),
            db.prepare(`
                INSERT INTO moves (room_id, player_id, role, turn, from_node, to_node, timestamp, elapsed_seconds)
                VALUES (?, ?, ?, 0, ?, ?, ?, 0)
            `).bind(roomId, aiId, aiRole, aiStartNode, aiStartNode, now)
        );
    }

    await db.batch(stmts);

    return jsonResponse({
        success: true,
        roomId,
        playerId,
        role: hostRole,
        startNode: hostStartNode,
        goalNode: victimGoal,
        mapType,
        mapTheme,
        isAiMode,
    }, headers);
}

// ルーム参加
async function handleJoinRoom(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    if (!roomId || roomId.length !== 4) {
        return jsonResponse({ error: '数字4桁のルームコードを入力してください' }, headers, 400);
    }

    const playerName = sanitizeName(body.playerName, 'ゲスト');
    const db = env.DB;

    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) {
        return jsonResponse({ error: 'ルームが見つかりません' }, headers, 404);
    }
    if (room.status !== 'waiting') {
        return jsonResponse({ error: 'このルームは既に対戦中または終了しています' }, headers, 400);
    }

    const existingPlayers = await db.prepare(
        'SELECT * FROM players WHERE room_id = ? ORDER BY joined_at ASC'
    ).bind(room.id).all();
    const list = existingPlayers.results || [];

    if (list.length === 0) {
        await deleteRoomCompletely(db, room.id);
        return jsonResponse({ error: 'ルームが見つかりません' }, headers, 404);
    }
    if (list.length >= 2) {
        return jsonResponse({ error: 'ルームが満員です' }, headers, 400);
    }

    const hostPlayer = list[0];
    const role = hostPlayer.role === 'criminal' ? 'victim' : 'criminal';
    const startNode = pickPartnerStart(room.map_type, room.victim_goal_node, hostPlayer.role, hostPlayer.current_node);
    const playerId = 'p_' + Math.random().toString(36).substring(2, 10);
    const now = Date.now();

    await db.prepare(`
        INSERT INTO players (id, room_id, role, name, current_node, last_seen_at, joined_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(playerId, room.id, role, playerName, startNode, now, now).run();

    // 同時参加で3人以上になった場合は後着を取り消す
    const afterJoin = await db.prepare(
        'SELECT id FROM players WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC'
    ).bind(room.id).all();
    const joinedIds = (afterJoin.results || []).map(p => p.id);
    if (joinedIds.indexOf(playerId) >= 2) {
        await db.prepare('DELETE FROM players WHERE id = ? AND room_id = ?').bind(playerId, room.id).run();
        return jsonResponse({ error: 'ルームが満員です' }, headers, 400);
    }

    return jsonResponse({
        success: true,
        roomId: room.id,
        playerId,
        role,
        startNode,
        mapType: room.map_type,
        mapTheme: room.map_theme || 'residential',
    }, headers);
}

// ロビー退出
async function handleLeaveRoom(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    const playerId = body.playerId;
    if (!roomId || !playerId) {
        return jsonResponse({ error: '不正なリクエストです' }, headers, 400);
    }

    const db = env.DB;
    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) {
        return jsonResponse({ success: true, roomClosed: true }, headers);
    }
    if (room.status !== 'waiting') {
        return jsonResponse({ success: true, roomClosed: false, status: room.status }, headers);
    }

    const players = await db.prepare(
        'SELECT * FROM players WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC'
    ).bind(roomId).all();
    const list = players.results || [];
    const target = list.find(p => p.id === playerId);
    if (!target) {
        return jsonResponse({ success: true, roomClosed: false }, headers);
    }

    const isHost = list[0] && list[0].id === playerId;
    if (isHost || list.length <= 1) {
        await deleteRoomCompletely(db, roomId);
        return jsonResponse({ success: true, roomClosed: true }, headers);
    }

    await db.prepare('DELETE FROM players WHERE id = ? AND room_id = ?').bind(playerId, roomId).run();
    return jsonResponse({ success: true, roomClosed: false }, headers);
}

// ゲーム開始
async function handleStartGame(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    const playerId = body.playerId;
    const db = env.DB;

    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) return jsonResponse({ error: 'ルームが見つかりません' }, headers, 404);

    if (room.status === 'playing') {
        return jsonResponse({ success: true, alreadyStarted: true, startedAt: room.started_at }, headers);
    }
    if (room.status !== 'waiting') {
        return jsonResponse({ error: 'このルームは既に終了しています' }, headers, 400);
    }

    const players = await db.prepare(
        'SELECT * FROM players WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC'
    ).bind(roomId).all();
    const list = players.results || [];
    if (list.length < 2) {
        return jsonResponse({ error: 'プレイヤーが2人揃っていません' }, headers, 400);
    }
    if (playerId && list[0].id !== playerId) {
        return jsonResponse({ error: 'ゲーム開始はホストのみ実行できます' }, headers, 403);
    }

    const now = Date.now();
    // 2人揃って開始する瞬間にゴール・被害者・犯罪者の3点均衡配置を確定
    const setup = pickBalancedSetup(room.map_type);
    const updateRes = await db.prepare(`
        UPDATE rooms SET status = 'playing', started_at = ?, current_turn = 1, victim_goal_node = ?
        WHERE id = ? AND status = 'waiting'
    `).bind(now, setup.goal, roomId).run();

    if (!updateRes.meta || updateRes.meta.changes === 0) {
        const latest = await db.prepare('SELECT started_at FROM rooms WHERE id = ?').bind(roomId).first();
        return jsonResponse({ success: true, alreadyStarted: true, startedAt: latest?.started_at || now }, headers);
    }

    const stmts = [];
    for (const p of list) {
        const assignedNode = p.role === 'victim' ? setup.victim : setup.criminal;
        stmts.push(
            db.prepare(`
                UPDATE players
                SET current_node = ?, last_seen_at = ?, is_turn_ready = 0, pending_move_node = NULL, pending_chat_text = NULL
                WHERE id = ? AND room_id = ?
            `).bind(assignedNode, now, p.id, roomId),
            db.prepare(`
                INSERT INTO moves (room_id, player_id, role, turn, from_node, to_node, timestamp, elapsed_seconds)
                VALUES (?, ?, ?, 0, ?, ?, ?, 0)
            `).bind(roomId, p.id, p.role, assignedNode, assignedNode, now)
        );
    }
    await db.batch(stmts);

    return jsonResponse({ success: true, startedAt: now, goalNode: setup.goal }, headers);
}

// 双方の未確定行動が揃っている場合にアトミックにターン解決を行う
async function tryResolveTurn(db, room, now) {
    if (!room || room.status !== 'playing') return null;

    const playersRes = await db.prepare(
        'SELECT * FROM players WHERE room_id = ? ORDER BY joined_at ASC'
    ).bind(room.id).all();
    const playersInRoom = playersRes.results || [];
    if (playersInRoom.length < 2) return null;

    const currentTurn = room.current_turn || 1;
    const allReady = playersInRoom.every(p => p.is_turn_ready === currentTurn && p.pending_move_node);
    if (!allReady) return null;

    const elapsedSec = room.started_at ? Math.max(0, Math.floor((now - room.started_at) / 1000)) : 0;
    const isChatBlocked = playersInRoom.some(p => p.is_blocked === 1);

    const moveRecords = {};
    for (const p of playersInRoom) {
        const fromNode = p.current_node;
        const targetNode = isValidMove(room.map_type, fromNode, p.pending_move_node)
            ? p.pending_move_node
            : fromNode;
        moveRecords[p.id] = { from: fromNode, to: targetNode };
    }

    const victim = playersInRoom.find(p => p.role === 'victim');
    const criminal = playersInRoom.find(p => p.role === 'criminal');

    let isGameOver = false;
    let winner = null;
    let finishReason = null;

    if (victim && criminal) {
        const vm = moveRecords[victim.id];
        const cm = moveRecords[criminal.id];
        const sameNode = vm.to === cm.to;
        const swapped = vm.from !== vm.to && vm.from === cm.to && vm.to === cm.from;

        if (sameNode || swapped) {
            isGameOver = true;
            winner = 'criminal';
            finishReason = sameNode
                ? `第${currentTurn}ターン：犯罪者が同じ交差点で被害者を確保しました！`
                : `第${currentTurn}ターン：すれ違いざまに犯罪者に接触されました！`;
        } else if (vm.to === room.victim_goal_node) {
            isGameOver = true;
            winner = 'victim';
            finishReason = `第${currentTurn}ターン：被害者が目的地（安全地帯）に逃げ込みました！`;
        } else if (room.started_at && now - room.started_at >= (room.time_limit || TIME_LIMIT_SEC) * 1000) {
            isGameOver = true;
            winner = 'victim';
            finishReason = '制限時間逃げ切り成功！警察が到着して安全が確保されました！';
        }
    }

    // 条件付きUPDATEでターン解決権を排他獲得
    let claimRes;
    if (isGameOver) {
        claimRes = await db.prepare(`
            UPDATE rooms SET status = 'finished', ended_at = ?, winner = ?, finish_reason = ?
            WHERE id = ? AND status = 'playing' AND current_turn = ?
        `).bind(now, winner, finishReason, room.id, currentTurn).run();
    } else {
        claimRes = await db.prepare(`
            UPDATE rooms SET current_turn = ?
            WHERE id = ? AND status = 'playing' AND current_turn = ?
        `).bind(currentTurn + 1, room.id, currentTurn).run();
    }

    if (!claimRes.meta || claimRes.meta.changes === 0) {
        // 別の同時リクエストが既に解決権を獲得済み
        const latestRoom = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(room.id).first();
        return {
            turnResolved: true,
            currentTurn: latestRoom ? (latestRoom.current_turn || currentTurn) : currentTurn,
            isGameOver: latestRoom ? latestRoom.status === 'finished' : isGameOver,
            winner: latestRoom ? latestRoom.winner : winner,
            finishReason: latestRoom ? latestRoom.finish_reason : finishReason,
        };
    }

    // 解決権を得た単一リクエストのみが移動・チャット・フラグリセットを一括反映
    const stmts = [];
    for (const p of playersInRoom) {
        const rec = moveRecords[p.id];
        stmts.push(
            db.prepare(`
                UPDATE players
                SET current_node = ?, pending_move_node = NULL, pending_chat_text = NULL, is_turn_ready = 0
                WHERE id = ? AND room_id = ? AND is_turn_ready = ?
            `).bind(rec.to, p.id, room.id, currentTurn),
            db.prepare(`
                INSERT INTO moves (room_id, player_id, role, turn, from_node, to_node, timestamp, elapsed_seconds)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(room.id, p.id, p.role, currentTurn, rec.from, rec.to, now, elapsedSec)
        );

        const chatText = !isChatBlocked && p.pending_chat_text ? p.pending_chat_text.trim().slice(0, MAX_CHAT_LEN) : '';
        if (chatText) {
            stmts.push(
                db.prepare(`
                    INSERT INTO messages (room_id, player_id, role, sender_name, turn, content, sender_node_at_time, timestamp, elapsed_seconds)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `).bind(room.id, p.id, p.role, p.name, currentTurn, chatText, rec.to, now, elapsedSec)
            );
        }
    }

    await db.batch(stmts);

    return {
        turnResolved: true,
        currentTurn: isGameOver ? currentTurn : currentTurn + 1,
        isGameOver,
        winner,
        finishReason,
    };
}

// ゲーム状態取得
async function handleGetGameState(request, env, headers, url) {
    const roomId = normalizeRoomId(url.searchParams.get('roomId'));
    const playerId = request.headers.get('X-Player-Id') || url.searchParams.get('playerId');
    if (!roomId) return jsonResponse({ error: 'ルームIDが必要です' }, headers, 400);

    const db = env.DB;
    let room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) return jsonResponse({ error: 'ルームが存在しません' }, headers, 404);

    const now = Date.now();

    if (playerId) {
        await db.prepare('UPDATE players SET last_seen_at = ? WHERE id = ? AND room_id = ?').bind(now, playerId, roomId).run();
    }

    // 万一両者提出済みのまま未解決だった場合は自動救済
    if (room.status === 'playing') {
        const rescued = await tryResolveTurn(db, room, now);
        if (rescued) {
            room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
        }
    }

    let isInitialPeek = false;
    let remainingTime = room.time_limit || TIME_LIMIT_SEC;

    if (room.status === 'playing' && room.started_at) {
        const elapsedMs = Math.max(0, now - room.started_at);
        const elapsedSec = Math.floor(elapsedMs / 1000);
        remainingTime = Math.max(0, (room.time_limit || TIME_LIMIT_SEC) - elapsedSec);

        // 第1ターン解決まで（双方が1手目を確定するまで）初期位置を開示
        if ((room.current_turn || 1) === 1) {
            isInitialPeek = true;
        }

        if (remainingTime <= 0) {
            const timeoutReason = '制限時間逃げ切り成功！警察が到着して安全が確保されました！';
            const res = await db.prepare(`
                UPDATE rooms SET status = 'finished', ended_at = ?, winner = 'victim', finish_reason = ?
                WHERE id = ? AND status = 'playing'
            `).bind(now, timeoutReason, roomId).run();
            if (res.meta && res.meta.changes > 0) {
                room.status = 'finished';
                room.winner = 'victim';
                room.finish_reason = timeoutReason;
                isInitialPeek = false;
            } else {
                room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
            }
        }
    }

    const playersRes = await db.prepare(
        'SELECT * FROM players WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC'
    ).bind(roomId).all();
    const playersList = playersRes.results || [];
    const myPlayer = playersList.find(p => p.id === playerId);
    const opponentPlayer = playersList.find(p => p.id !== playerId);
    const isChatBlocked = playersList.some(p => p.is_blocked === 1);

    const activeTurn = room.current_turn || 1;
    const sanitizedPlayers = playersList.map(p => {
        const isSelf = p.id === playerId;
        const canSee = isSelf || room.status === 'finished' || isInitialPeek;
        const lastSeenAgo = p.last_seen_at ? Math.max(0, Math.floor((now - p.last_seen_at) / 1000)) : null;

        return {
            id: p.id,
            name: p.name,
            role: p.role,
            isBlocked: p.is_blocked === 1,
            isTurnReady: p.is_turn_ready === activeTurn,
            lastSeenAgo,
            currentNode: canSee ? p.current_node : null,
            isSelf,
        };
    });

    // 最新メッセージを取りこぼさないよう降順取得後に昇順ソート
    const messagesRes = await db.prepare(`
        SELECT * FROM (
            SELECT id, player_id, role, sender_name, turn, content, timestamp, elapsed_seconds
            FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT ?
        ) ORDER BY id ASC
    `).bind(roomId, CHAT_FETCH_LIMIT).all();

    const oppLastSeenAgo = !room.is_ai_mode && opponentPlayer && opponentPlayer.last_seen_at
        ? Math.max(0, Math.floor((now - opponentPlayer.last_seen_at) / 1000))
        : null;
    const isOpponentDisconnected = !room.is_ai_mode && oppLastSeenAgo !== null && oppLastSeenAgo >= 10;

    return jsonResponse({
        room: {
            id: room.id,
            status: room.status,
            mapType: room.map_type,
            mapTheme: room.map_theme || 'residential',
            timeLimit: room.time_limit || TIME_LIMIT_SEC,
            remainingTime,
            currentTurn: room.current_turn || 1,
            maxTurns: room.max_turns || MAP_CONFIGS[normalizeMapType(room.map_type)].maxTurns,
            victimGoalNode: room.victim_goal_node,
            winner: room.winner,
            finishReason: room.finish_reason,
            isInitialPeek,
            isChatBlocked,
            isAiMode: !!room.is_ai_mode,
        },
        myStatus: {
            isReady: myPlayer ? (myPlayer.is_turn_ready === activeTurn) : false,
            pendingMoveNode: myPlayer && myPlayer.is_turn_ready === activeTurn ? myPlayer.pending_move_node : null,
        },
        opponentStatus: {
            isReady: opponentPlayer ? (opponentPlayer.is_turn_ready === activeTurn) : false,
            lastSeenAgo: oppLastSeenAgo,
            isDisconnected: isOpponentDisconnected,
        },
        players: sanitizedPlayers,
        messages: messagesRes.results || [],
    }, headers);
}

// チャット送信
async function handleSendChat(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    const playerId = body.playerId;
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, MAX_CHAT_LEN) : '';

    if (!content) {
        return jsonResponse({ error: 'メッセージを入力してください' }, headers, 400);
    }

    const db = env.DB;
    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) return jsonResponse({ error: 'ルームが存在しません' }, headers, 404);
    if (room.status !== 'playing') {
        return jsonResponse({ error: '対戦中のみメッセージを送信できます' }, headers, 400);
    }

    const playersRes = await db.prepare('SELECT * FROM players WHERE room_id = ?').bind(roomId).all();
    const playersList = playersRes.results || [];
    const player = playersList.find(p => p.id === playerId);
    if (!player) return jsonResponse({ error: 'プレイヤーが見つかりません' }, headers, 404);

    if (playersList.some(p => p.is_blocked === 1)) {
        return jsonResponse({ error: 'ブロック済みのためメッセージを送信できません' }, headers, 403);
    }

    const now = Date.now();
    const elapsedSec = room.started_at ? Math.max(0, Math.floor((now - room.started_at) / 1000)) : 0;
    const currentTurn = room.current_turn || 1;

    await db.prepare(`
        INSERT INTO messages (room_id, player_id, role, sender_name, turn, content, sender_node_at_time, timestamp, elapsed_seconds)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(roomId, playerId, player.role, player.name, currentTurn, content, player.current_node, now, elapsedSec).run();

    return jsonResponse({ success: true }, headers);
}

// 被害者によるブロック＆削除（即勝利は行わず、追跡・チャットを遮断）
async function handleBlock(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    const playerId = body.playerId;
    const db = env.DB;

    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) return jsonResponse({ error: 'ルームが存在しません' }, headers, 404);
    if (room.status !== 'playing') {
        return jsonResponse({ error: '対戦中のみブロックを実行できます' }, headers, 400);
    }

    const player = await db.prepare(
        'SELECT * FROM players WHERE id = ? AND room_id = ?'
    ).bind(playerId, roomId).first();
    if (!player || player.role !== 'victim') {
        return jsonResponse({ error: '被害者のみがブロックを実行できます' }, headers, 403);
    }

    const updateRes = await db.prepare(
        'UPDATE players SET is_blocked = 1 WHERE id = ? AND room_id = ? AND is_blocked = 0'
    ).bind(playerId, roomId).run();

    if (!updateRes.meta || updateRes.meta.changes === 0) {
        return jsonResponse({
            success: true,
            isBlocked: true,
            alreadyBlocked: true,
            isGameOver: false,
            winner: null,
            finishReason: null,
        }, headers);
    }

    const now = Date.now();
    const elapsedSec = room.started_at ? Math.max(0, Math.floor((now - room.started_at) / 1000)) : 0;
    const currentTurn = room.current_turn || 1;

    await db.prepare(`
        INSERT INTO messages (room_id, player_id, role, sender_name, turn, content, sender_node_at_time, timestamp, elapsed_seconds)
        VALUES (?, 'system', 'system', '防犯システム', ?, '被害者が相手をブロックしました。以降のチャット送受信は停止されます。', '', ?, ?)
    `).bind(roomId, currentTurn, now, elapsedSec).run();

    return jsonResponse({
        success: true,
        isBlocked: true,
        isGameOver: false,
        winner: null,
        finishReason: null,
    }, headers);
}

// 終了後の振り返りデータ取得
async function handleGetReview(request, env, headers, url) {
    const roomId = normalizeRoomId(url.searchParams.get('roomId'));
    if (!roomId) return jsonResponse({ error: 'ルームIDが必要です' }, headers, 400);

    const db = env.DB;
    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) return jsonResponse({ error: 'ルームが存在しません' }, headers, 404);
    if (room.status !== 'finished') {
        return jsonResponse({ error: 'ゲーム終了後のみ振り返りデータを閲覧できます' }, headers, 403);
    }

    const players = await db.prepare('SELECT * FROM players WHERE room_id = ? ORDER BY joined_at ASC').bind(roomId).all();
    const moves = await db.prepare('SELECT * FROM moves WHERE room_id = ? ORDER BY id ASC').bind(roomId).all();
    const messages = await db.prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY id ASC').bind(roomId).all();

    return jsonResponse({
        room,
        players: players.results || [],
        moves: moves.results || [],
        messages: messages.results || [],
    }, headers);
}

// ターン行動提出
async function handleTurnAction(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    const playerId = body.playerId;
    const toNode = body.toNode;
    const rawChat = typeof body.chatText === 'string' ? body.chatText.trim().slice(0, MAX_CHAT_LEN) : '';

    const db = env.DB;
    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room || room.status !== 'playing') {
        return jsonResponse({ error: 'ゲームがプレイ中ではありません' }, headers, 400);
    }

    const playersRes = await db.prepare('SELECT * FROM players WHERE room_id = ?').bind(roomId).all();
    const playersList = playersRes.results || [];
    const mover = playersList.find(p => p.id === playerId);
    if (!mover) return jsonResponse({ error: 'プレイヤーが見つかりません' }, headers, 404);

    const now = Date.now();
    const currentTurn = room.current_turn || 1;

    if (mover.is_turn_ready !== currentTurn) {
        if (!isValidMove(room.map_type, mover.current_node, toNode)) {
            return jsonResponse({ error: '選択した交差点へは移動できません' }, headers, 400);
        }

        const isChatBlocked = playersList.some(p => p.is_blocked === 1);
        const pendingChat = isChatBlocked ? '' : rawChat;

        await db.prepare(`
            UPDATE players
            SET pending_move_node = ?, pending_chat_text = ?, is_turn_ready = ?, last_seen_at = ?
            WHERE id = ? AND room_id = ? AND is_turn_ready != ?
        `).bind(toNode, pendingChat, currentTurn, now, playerId, roomId, currentTurn).run();
    }

    const resolved = await tryResolveTurn(db, room, now);
    if (!resolved) {
        return jsonResponse({
            success: true,
            waitingOpponent: true,
            currentTurn: room.current_turn || 1,
        }, headers);
    }

    return jsonResponse({
        success: true,
        ...resolved,
    }, headers);
}

// 接続切断・退出・降伏によるゲーム終了
async function handleAbandonGame(request, env, headers) {
    const body = await request.json();
    const roomId = normalizeRoomId(body.roomId);
    const playerId = body.playerId;
    const reason = body.reason;
    const isSurrender = !!body.isSurrender;

    const db = env.DB;
    const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) return jsonResponse({ error: 'ルームが存在しません' }, headers, 404);

    if (room.status === 'finished') {
        return jsonResponse({
            success: true,
            alreadyFinished: true,
            winner: room.winner,
            finishReason: room.finish_reason,
        }, headers);
    }
    if (room.status !== 'playing') {
        return jsonResponse({ error: 'ゲームがプレイ中ではありません' }, headers, 400);
    }

    const playersRes = await db.prepare('SELECT * FROM players WHERE room_id = ?').bind(roomId).all();
    const list = playersRes.results || [];
    const targetPlayer = list.find(p => p.id === playerId);
    if (!targetPlayer) {
        return jsonResponse({ error: 'プレイヤーが見つかりません' }, headers, 404);
    }
    const otherPlayer = list.find(p => p.id !== playerId);

    const now = Date.now();
    let winner;
    let finishReason;

    if (isSurrender) {
        // playerId は降伏した本人なので相手側を勝者とする
        winner = otherPlayer ? otherPlayer.role : (targetPlayer.role === 'victim' ? 'criminal' : 'victim');
        finishReason = reason || '相手が降伏したため勝利！';
    } else {
        // playerId は接続を維持している側なので本人を勝者とする
        winner = targetPlayer.role;
        finishReason = reason || (otherPlayer ? `相手（${otherPlayer.name}）の通信切断によりゲーム終了` : '通信切断によりゲーム終了');
    }

    const updateRes = await db.prepare(`
        UPDATE rooms SET status = 'finished', ended_at = ?, winner = ?, finish_reason = ?
        WHERE id = ? AND status = 'playing'
    `).bind(now, winner, finishReason, roomId).run();

    if (!updateRes.meta || updateRes.meta.changes === 0) {
        const latest = await db.prepare('SELECT winner, finish_reason FROM rooms WHERE id = ?').bind(roomId).first();
        return jsonResponse({
            success: true,
            alreadyFinished: true,
            winner: latest?.winner || winner,
            finishReason: latest?.finish_reason || finishReason,
        }, headers);
    }

    return jsonResponse({
        success: true,
        winner,
        finishReason,
    }, headers);
}
