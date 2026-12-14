/**
 * API 通信マネージャー (api.js) - ターン制心理戦対応
 *
 * 各ターンで移動先とチャットを提出し、両者が揃ったタイミングで同時解決します。
 * Cloudflare Workers API とローカル擬似サーバーの両方に対応します。
 */

const LOCAL_MAP_CONFIGS = {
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

class ApiService {
    constructor() {
        const savedUrl = localStorage.getItem('crime_server_url');
        // デフォルトでデプロイ済みCloudflare Workersを使用
        this.serverUrl = savedUrl !== null ? savedUrl : 'https://crime-avoiding-game.rowpilot-jp.workers.dev';
        this.broadcastChannel = null;
        this.localDbKey = 'crime_game_local_data';
        this.onLocalUpdateCallback = null;

        this.initLocalChannel();
    }

    setServerUrl(url) {
        this.serverUrl = (url || '').trim().replace(/\/$/, '');
        localStorage.setItem('crime_server_url', this.serverUrl);
    }

    setLocalUpdateCallback(callback) {
        this.onLocalUpdateCallback = typeof callback === 'function' ? callback : null;
    }

    normalizeMapType(mapType) {
        return LOCAL_MAP_CONFIGS[mapType] ? mapType : '3x3';
    }

    normalizeMapTheme(mapTheme) {
        return mapTheme === 'night_town' || mapTheme === 'night' ? 'night_town' : 'residential';
    }

    normalizeRoomId(raw) {
        if (raw == null) return '';
        return String(raw)
            .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
            .replace(/[^0-9]/g, '')
            .trim();
    }

    sanitizeName(raw, fallback) {
        const trimmed = typeof raw === 'string' ? raw.trim().slice(0, 24) : '';
        return trimmed || fallback;
    }

    isAiRoom(roomId) {
        if (!roomId) return false;
        try {
            const data = this.getLocalData();
            return !!(data.rooms && data.rooms[roomId] && data.rooms[roomId].isAiMode);
        } catch (e) {
            return false;
        }
    }

    getAiPlayerId(roomId) {
        return `ai_${roomId}`;
    }

    isRemoteMode() {
        return !!this.serverUrl;
    }

    initLocalChannel() {
        if (typeof BroadcastChannel !== 'undefined') {
            this.broadcastChannel = new BroadcastChannel('crime_game_channel');
            this.broadcastChannel.onmessage = (event) => {
                if (this.onLocalUpdateCallback) {
                    this.onLocalUpdateCallback(event.data);
                }
            };
        }
    }

    getLocalData() {
        try {
            const raw = localStorage.getItem(this.localDbKey);
            if (!raw) return { rooms: {}, players: {}, moves: [], messages: [] };
            const parsed = JSON.parse(raw);
            return {
                rooms: parsed.rooms || {},
                players: parsed.players || {},
                moves: Array.isArray(parsed.moves) ? parsed.moves : [],
                messages: Array.isArray(parsed.messages) ? parsed.messages : [],
            };
        } catch (e) {
            return { rooms: {}, players: {}, moves: [], messages: [] };
        }
    }

    saveLocalData(data) {
        localStorage.setItem(this.localDbKey, JSON.stringify(data));
        if (this.broadcastChannel) {
            this.broadcastChannel.postMessage({ type: 'DATA_SYNC', timestamp: Date.now() });
        }
    }

    cleanupOldLocalData(data, now) {
        const TTL_MS = 24 * 60 * 60 * 1000;
        const removeIds = new Set();

        const roomEntries = Object.values(data.rooms);
        for (const r of roomEntries) {
            const refTime = r.status === 'finished' ? (r.ended_at || r.created_at || 0) : (r.created_at || 0);
            if (now - refTime > TTL_MS) {
                removeIds.add(r.id);
            }
        }

        // 終了済みルームは直近15件まで保持
        const finishedRooms = roomEntries
            .filter(r => r.status === 'finished' && !removeIds.has(r.id))
            .sort((a, b) => (b.ended_at || b.created_at || 0) - (a.ended_at || a.created_at || 0));
        if (finishedRooms.length > 15) {
            for (const oldRoom of finishedRooms.slice(15)) {
                removeIds.add(oldRoom.id);
            }
        }

        if (removeIds.size === 0) return;

        for (const id of removeIds) {
            delete data.rooms[id];
        }
        for (const pid of Object.keys(data.players)) {
            if (removeIds.has(data.players[pid].room_id)) {
                delete data.players[pid];
            }
        }
        data.moves = data.moves.filter(m => !removeIds.has(m.room_id));
        data.messages = data.messages.filter(m => !removeIds.has(m.room_id));
    }

    get TIME_LIMIT_SEC() { return 900; }

    getEdgeKey(u, v) {
        return u < v ? `${u}--${v}` : `${v}--${u}`;
    }

    getValidMoves(mapType, nodeId) {
        const cfg = LOCAL_MAP_CONFIGS[this.normalizeMapType(mapType)];
        if (typeof nodeId !== 'string') return [];
        const m = /^node_(\d+)_(\d+)$/.exec(nodeId);
        if (!m) return [];
        const x = Number(m[1]);
        const y = Number(m[2]);
        if (x < 0 || x >= cfg.size || y < 0 || y >= cfg.size) return [];

        const blocked = new Set(cfg.blocked.map(([u, v]) => this.getEdgeKey(u, v)));
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const moves = [];
        for (const [dx, dy] of dirs) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= cfg.size || ny < 0 || ny >= cfg.size) continue;
            const nextId = `node_${nx}_${ny}`;
            if (!blocked.has(this.getEdgeKey(nodeId, nextId))) {
                moves.push(nextId);
            }
        }
        return moves;
    }

    isValidMove(mapType, fromNode, toNode) {
        if (typeof toNode !== 'string' || fromNode === toNode) return false;
        return this.getValidMoves(mapType, fromNode).includes(toNode);
    }

    bfsDistances(mapType, startNode) {
        const dist = { [startNode]: 0 };
        const queue = [startNode];
        let head = 0;
        while (head < queue.length) {
            const curr = queue[head++];
            const nextDist = dist[curr] + 1;
            for (const nb of this.getValidMoves(mapType, curr)) {
                if (dist[nb] === undefined) {
                    dist[nb] = nextDist;
                    queue.push(nb);
                }
            }
        }
        return dist;
    }

    // ゴール・被害者・犯罪者の3点を実道路距離バランス条件で同時抽選
    pickBalancedSetup(mapType) {
        const normType = this.normalizeMapType(mapType);
        const cfg = LOCAL_MAP_CONFIGS[normType];
        const nodes = [];
        for (let x = 0; x < cfg.size; x++) {
            for (let y = 0; y < cfg.size; y++) {
                nodes.push(`node_${x}_${y}`);
            }
        }

        const distCache = {};
        for (const n of nodes) {
            distCache[n] = this.bfsDistances(normType, n);
        }
        const pick = arr => arr[Math.floor(Math.random() * arr.length)];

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
                if (pairs.length > 0) byGoal.set(goal, pairs);
            }
            return byGoal;
        };

        // 加害者がゴールに1〜3マス近い配置を 75% / 20% / 5% で抽選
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
            const goal = pick(Array.from(byGoal.keys()));
            const pair = pick(byGoal.get(goal));
            return { goal, victim: pair.victim, criminal: pair.criminal };
        }

        const goal = pick(nodes);
        const rem1 = nodes.filter(n => n !== goal);
        const victim = pick(rem1);
        return { goal, victim, criminal: pick(rem1.filter(n => n !== victim)) };
    }

    // 完全追跡モード(argmax)向け: ブロックしない限りどの逃走ルートでも100%捕獲される初期配置を抽選
    pickUnescapableSetup(mapType) {
        const normType = this.normalizeMapType(mapType);
        const cfg = LOCAL_MAP_CONFIGS[normType];
        const size = cfg.size;
        const N = size * size;
        const pick = arr => arr[Math.floor(Math.random() * arr.length)];

        if (!this._unescapableSetupCache) {
            this._unescapableSetupCache = {};
        }

        if (!this._unescapableSetupCache[normType]) {
            const idxToId = idx => `node_${idx % size}_${Math.floor(idx / size)}`;
            const blocked = new Set(cfg.blocked.map(([u, v]) => this.getEdgeKey(u, v)));
            const adj = Array.from({ length: N }, () => []);
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const u = y * size + x;
                    const uId = idxToId(u);
                    for (const [dx, dy] of dirs) {
                        const nx = x + dx;
                        const ny = y + dy;
                        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
                        const v = ny * size + nx;
                        if (!blocked.has(this.getEdgeKey(uId, idxToId(v)))) {
                            adj[u].push(v);
                        }
                    }
                }
            }

            const dist = Array.from({ length: N }, () => new Int16Array(N).fill(999));
            for (let s = 0; s < N; s++) {
                dist[s][s] = 0;
                const q = [s];
                let head = 0;
                while (head < q.length) {
                    const cur = q[head++];
                    const nd = dist[s][cur] + 1;
                    for (const nb of adj[cur]) {
                        if (dist[s][nb] > nd) {
                            dist[s][nb] = nd;
                            q.push(nb);
                        }
                    }
                }
            }

            const INF = 999;
            const strictByGoal = new Map();
            const relaxedByGoal = new Map();

            for (let g = 0; g < N; g++) {
                const winTurns = Array.from({ length: N }, () => new Int16Array(N).fill(INF));
                let changed = true;
                let iter = 0;
                while (changed && iter < 64) {
                    changed = false;
                    iter++;
                    for (let v = 0; v < N; v++) {
                        if (v === g) continue;
                        const vMoves = adj[v];
                        for (let c = 0; c < N; c++) {
                            if (v === c) continue;
                            const cMoves = adj[c];
                            let worstForCrim = 0;
                            for (let i = 0; i < vMoves.length; i++) {
                                const v2 = vMoves[i];
                                let bestForCrim = INF;
                                for (let j = 0; j < cMoves.length; j++) {
                                    const c2 = cMoves[j];
                                    if (c2 === v2 || (v === c2 && v2 === c)) {
                                        bestForCrim = 1;
                                        break;
                                    }
                                    if (v2 === g) continue;
                                    const sub = winTurns[v2][c2];
                                    if (sub + 1 < bestForCrim) bestForCrim = sub + 1;
                                }
                                if (bestForCrim > worstForCrim) {
                                    worstForCrim = bestForCrim;
                                    if (worstForCrim >= INF) break;
                                }
                            }
                            if (worstForCrim < winTurns[v][c]) {
                                winTurns[v][c] = worstForCrim;
                                changed = true;
                            }
                        }
                    }
                }

                const goalId = idxToId(g);
                const strictPairs = [];
                const relaxedPairs = [];
                for (let v = 0; v < N; v++) {
                    if (v === g) continue;
                    const dVG = dist[v][g];
                    if (dVG < 3) continue;
                    for (let c = 0; c < N; c++) {
                        if (c === g || c === v) continue;
                        const w = winTurns[v][c];
                        if (w >= INF) continue;
                        const dVC = dist[v][c];
                        const dCG = dist[c][g];
                        if (dVC >= 3 && dCG >= 2 && w >= 3) {
                            strictPairs.push({ victim: idxToId(v), criminal: idxToId(c), winTurns: w });
                        } else if (dVC >= 2 && dCG >= 2 && w >= 2) {
                            relaxedPairs.push({ victim: idxToId(v), criminal: idxToId(c), winTurns: w });
                        }
                    }
                }

                if (strictPairs.length > 0) strictByGoal.set(goalId, strictPairs);
                if (relaxedPairs.length > 0) relaxedByGoal.set(goalId, relaxedPairs);
            }

            this._unescapableSetupCache[normType] = strictByGoal.size > 0 ? strictByGoal : relaxedByGoal;
        }

        const byGoal = this._unescapableSetupCache[normType];
        if (byGoal && byGoal.size > 0) {
            const goal = pick(Array.from(byGoal.keys()));
            const pair = pick(byGoal.get(goal));
            return { goal, victim: pair.victim, criminal: pair.criminal };
        }
        return this.pickBalancedSetup(normType);
    }

    async parseError(res, fallback) {
        try {
            const json = await res.json();
            return json.error || fallback;
        } catch (e) {
            return fallback;
        }
    }

    // ==========================================
    // API メソッド群
    // ==========================================

    // ルーム作成
    async createRoom(hostName, preferredRole, mapType = '3x3', isAiMode = false, mapTheme = 'residential', options = {}) {
        const normType = this.normalizeMapType(mapType);
        const normTheme = this.normalizeMapTheme(mapTheme);

        if (this.isRemoteMode() && !isAiMode) {
            const res = await fetch(`${this.serverUrl}/api/room/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ hostName, preferredRole, mapType: normType, isAiMode, mapTheme: normTheme })
            });
            if (!res.ok) throw new Error(await this.parseError(res, 'ルーム作成に失敗しました'));
            return await res.json();
        }

        // --- ローカル擬似サーバー ---
        const now = Date.now();
        const data = this.getLocalData();
        this.cleanupOldLocalData(data, now);

        let roomId = null;
        for (let attempt = 0; attempt < 50; attempt++) {
            const candidate = Math.floor(1000 + Math.random() * 9000).toString();
            if (!data.rooms[candidate]) {
                roomId = candidate;
                break;
            }
        }
        if (!roomId) throw new Error('ルーム番号の発行に失敗しました');

        const playerId = 'p_' + Math.random().toString(36).substring(2, 10);
        const hostRole = preferredRole === 'criminal' ? 'criminal' : 'victim';
        const guestRole = hostRole === 'criminal' ? 'victim' : 'criminal';

        const cfg = LOCAL_MAP_CONFIGS[normType];
        const isPerfectTracking = Boolean(isAiMode && options && options.perfectTracking);
        const setup = isPerfectTracking
            ? this.pickUnescapableSetup(normType)
            : this.pickBalancedSetup(normType);
        const victimGoal = setup.goal;

        data.rooms[roomId] = {
            id: roomId,
            status: isAiMode ? 'playing' : 'waiting',
            map_type: normType,
            map_theme: normTheme,
            current_turn: 1,
            max_turns: cfg.maxTurns,
            time_limit: this.TIME_LIMIT_SEC,
            start_nodes: { victim: setup.victim, criminal: setup.criminal },
            started_at: isAiMode ? now : null,
            ended_at: null,
            winner: null,
            finish_reason: null,
            victim_goal_node: victimGoal,
            created_at: now,
            isAiMode: !!isAiMode,
            is_perfect_tracking: isPerfectTracking
        };

        const hostStartNode = hostRole === 'victim' ? setup.victim : setup.criminal;
        data.players[playerId] = {
            id: playerId,
            room_id: roomId,
            role: hostRole,
            name: this.sanitizeName(hostName, 'あなた'),
            current_node: hostStartNode,
            pending_move_node: null,
            pending_chat_text: null,
            is_turn_ready: 0,
            is_blocked: 0,
            last_seen_at: now,
            joined_at: now
        };

        if (isAiMode) {
            const aiId = this.getAiPlayerId(roomId);
            const aiRole = guestRole;
            const aiStartNode = aiRole === 'victim' ? setup.victim : setup.criminal;
            data.players[aiId] = {
                id: aiId,
                room_id: roomId,
                role: aiRole,
                name: 'AI潜伏者',
                current_node: aiStartNode,
                pending_move_node: null,
                pending_chat_text: null,
                is_turn_ready: 0,
                is_blocked: 0,
                last_seen_at: now,
                joined_at: now + 1
            };
            data.moves.push({
                room_id: roomId,
                player_id: playerId,
                role: hostRole,
                turn: 0,
                from_node: hostStartNode,
                to_node: hostStartNode,
                timestamp: now,
                elapsed_seconds: 0
            });
            data.moves.push({
                room_id: roomId,
                player_id: aiId,
                role: aiRole,
                turn: 0,
                from_node: aiStartNode,
                to_node: aiStartNode,
                timestamp: now,
                elapsed_seconds: 0
            });
        }

        this.saveLocalData(data);

        return {
            success: true,
            roomId,
            playerId,
            role: hostRole,
            startNode: hostStartNode,
            goalNode: victimGoal,
            mapType: normType,
            mapTheme: normTheme,
            isAiMode: !!isAiMode,
            isPerfectTracking
        };
    }

    // ルーム参加
    async joinRoom(rawRoomId, playerName) {
        const roomId = this.normalizeRoomId(rawRoomId);
        if (!roomId || roomId.length !== 4) {
            throw new Error('数字4桁のルームコードを入力してください');
        }

        if (this.isRemoteMode()) {
            const res = await fetch(`${this.serverUrl}/api/room/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId, playerName })
            });
            if (!res.ok) throw new Error(await this.parseError(res, 'ルーム参加に失敗しました'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[roomId];
        if (!room) throw new Error('ルームが見つかりません');
        if (room.status !== 'waiting') throw new Error('このルームは既に対戦中または終了しています');

        const existingPlayers = Object.values(data.players)
            .filter(p => p.room_id === roomId)
            .sort((a, b) => (a.joined_at || 0) - (b.joined_at || 0));
        if (existingPlayers.length === 0) throw new Error('ルームが見つかりません');
        if (existingPlayers.length >= 2) throw new Error('ルームが満員です');

        const hostPlayer = existingPlayers[0];
        const role = hostPlayer.role === 'criminal' ? 'victim' : 'criminal';
        const fallbackSetup = room.start_nodes || this.pickBalancedSetup(room.map_type);
        const startNode = role === 'victim' ? fallbackSetup.victim : fallbackSetup.criminal;

        const playerId = 'p_' + Math.random().toString(36).substring(2, 10);
        const now = Date.now();

        data.players[playerId] = {
            id: playerId,
            room_id: roomId,
            role,
            name: this.sanitizeName(playerName, 'プレイヤー2'),
            current_node: startNode,
            pending_move_node: null,
            pending_chat_text: null,
            is_turn_ready: 0,
            is_blocked: 0,
            last_seen_at: now,
            joined_at: now
        };

        this.saveLocalData(data);

        return {
            success: true,
            roomId,
            playerId,
            role,
            startNode,
            mapType: room.map_type,
            mapTheme: room.map_theme || 'residential'
        };
    }

    // ロビー退出
    async leaveRoom(roomId, playerId) {
        const normId = this.normalizeRoomId(roomId);
        if (!normId || !playerId) return { success: true };

        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/room/leave`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId: normId, playerId })
            });
            if (!res.ok) throw new Error(await this.parseError(res, '退出に失敗しました'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room || room.status !== 'waiting') return { success: true, roomClosed: !room };

        const roomPlayers = Object.values(data.players)
            .filter(p => p.room_id === normId)
            .sort((a, b) => (a.joined_at || 0) - (b.joined_at || 0));
        const isHost = roomPlayers[0] && roomPlayers[0].id === playerId;

        if (isHost || roomPlayers.length <= 1) {
            delete data.rooms[normId];
            for (const p of roomPlayers) delete data.players[p.id];
            data.moves = data.moves.filter(m => m.room_id !== normId);
            data.messages = data.messages.filter(m => m.room_id !== normId);
            this.saveLocalData(data);
            return { success: true, roomClosed: true };
        }

        delete data.players[playerId];
        this.saveLocalData(data);
        return { success: true, roomClosed: false };
    }

    // ゲーム開始
    async startGame(roomId, playerId) {
        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/room/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId: normId, playerId })
            });
            if (!res.ok) throw new Error(await this.parseError(res, '開始に失敗しました'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room) throw new Error('ルームが存在しません');
        if (room.status === 'playing') {
            return { success: true, alreadyStarted: true, startedAt: room.started_at };
        }
        if (room.status !== 'waiting') {
            throw new Error('このルームは既に終了しています');
        }

        const roomPlayers = Object.values(data.players)
            .filter(p => p.room_id === normId)
            .sort((a, b) => (a.joined_at || 0) - (b.joined_at || 0));
        if (roomPlayers.length < 2) throw new Error('プレイヤーが揃っていません');

        const now = Date.now();
        const setup = this.pickBalancedSetup(room.map_type);
        room.status = 'playing';
        room.started_at = now;
        room.current_turn = 1;
        room.victim_goal_node = setup.goal;
        room.start_nodes = { victim: setup.victim, criminal: setup.criminal };

        for (const p of roomPlayers) {
            const assignedNode = p.role === 'victim' ? setup.victim : setup.criminal;
            p.current_node = assignedNode;
            p.is_turn_ready = 0;
            p.pending_move_node = null;
            p.pending_chat_text = null;
            p.last_seen_at = now;
            data.moves.push({
                room_id: normId,
                player_id: p.id,
                role: p.role,
                turn: 0,
                from_node: assignedNode,
                to_node: assignedNode,
                timestamp: now,
                elapsed_seconds: 0
            });
        }

        this.saveLocalData(data);
        return { success: true, startedAt: now, goalNode: setup.goal };
    }

    // ゲーム状態取得
    async getGameState(roomId, playerId) {
        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(
                `${this.serverUrl}/api/game/state?roomId=${encodeURIComponent(normId)}&playerId=${encodeURIComponent(playerId || '')}`,
                { headers: { 'X-Player-Id': playerId || '' } }
            );
            if (!res.ok) throw new Error(await this.parseError(res, '状態取得失敗'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room) throw new Error('ルームが存在しません');

        const now = Date.now();
        let dirty = false;

        if (playerId && data.players[playerId] && data.players[playerId].room_id === normId) {
            const prev = data.players[playerId].last_seen_at || 0;
            if (now - prev >= 1000) {
                data.players[playerId].last_seen_at = now;
                dirty = true;
            }
        }

        let isInitialPeek = false;
        let remainingTime = room.time_limit || this.TIME_LIMIT_SEC;

        if (room.status === 'playing' && room.started_at) {
            const elapsedMs = Math.max(0, now - room.started_at);
            const elapsedSec = Math.floor(elapsedMs / 1000);
            remainingTime = Math.max(0, (room.time_limit || this.TIME_LIMIT_SEC) - elapsedSec);

            // 第1ターン解決まで（双方が1手目を確定するまで）初期位置を開示
            if ((room.current_turn || 1) === 1) {
                isInitialPeek = true;
            }

            if (remainingTime <= 0) {
                room.status = 'finished';
                room.ended_at = now;
                room.winner = 'victim';
                room.finish_reason = '制限時間逃げ切り成功！警察が到着して安全が確保されました！';
                isInitialPeek = false;
                dirty = true;
            }
        }

        if (dirty) {
            localStorage.setItem(this.localDbKey, JSON.stringify(data));
        }

        const players = Object.values(data.players)
            .filter(p => p.room_id === normId)
            .sort((a, b) => (a.joined_at || 0) - (b.joined_at || 0));
        const myPlayer = players.find(p => p.id === playerId);
        const opponentPlayer = players.find(p => p.id !== playerId);
        const isChatBlocked = players.some(p => p.is_blocked === 1);

        const activeTurn = room.current_turn || 1;
        const sanitizedPlayers = players.map(p => {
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
                isSelf
            };
        });

        const messages = data.messages
            .filter(m => m.room_id === normId)
            .slice(-200)
            .map(m => ({
                id: m.id || m.timestamp,
                player_id: m.player_id,
                role: m.role,
                sender_name: m.sender_name,
                turn: m.turn,
                content: m.content,
                timestamp: m.timestamp,
                elapsed_seconds: m.elapsed_seconds
            }));

        const oppLastSeenAgo = !room.isAiMode && opponentPlayer && opponentPlayer.last_seen_at
            ? Math.max(0, Math.floor((now - opponentPlayer.last_seen_at) / 1000))
            : null;
        const isOpponentDisconnected = !room.isAiMode && oppLastSeenAgo !== null && oppLastSeenAgo >= 10;

        return {
            room: {
                id: room.id,
                status: room.status,
                mapType: room.map_type,
                mapTheme: room.map_theme || 'residential',
                currentTurn: room.current_turn || 1,
                maxTurns: room.max_turns || LOCAL_MAP_CONFIGS[this.normalizeMapType(room.map_type)].maxTurns,
                timeLimit: room.time_limit || this.TIME_LIMIT_SEC,
                remainingTime,
                victimGoalNode: room.victim_goal_node,
                winner: room.winner,
                finishReason: room.finish_reason,
                isInitialPeek,
                isChatBlocked,
                isAiMode: !!room.isAiMode,
                isPerfectTracking: !!room.is_perfect_tracking
            },
            myStatus: {
                isReady: myPlayer ? (myPlayer.is_turn_ready === activeTurn) : false,
                pendingMoveNode: myPlayer && myPlayer.is_turn_ready === activeTurn ? myPlayer.pending_move_node : null
            },
            opponentStatus: {
                isReady: opponentPlayer ? (opponentPlayer.is_turn_ready === activeTurn) : false,
                lastSeenAgo: oppLastSeenAgo,
                isDisconnected: isOpponentDisconnected
            },
            players: sanitizedPlayers,
            messages
        };
    }

    // ターン行動提出
    async submitTurnAction(roomId, playerId, toNode, chatText) {
        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/game/turn-action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId: normId, playerId, toNode, chatText })
            });
            if (!res.ok) throw new Error(await this.parseError(res, '行動提出エラー'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room || room.status !== 'playing') throw new Error('ゲーム中ではありません');

        const mover = data.players[playerId];
        if (!mover || mover.room_id !== normId) throw new Error('プレイヤーが見つかりません');

        const roomPlayers = Object.values(data.players).filter(p => p.room_id === normId);
        const isChatBlocked = roomPlayers.some(p => p.is_blocked === 1);
        const currentTurn = room.current_turn || 1;

        if (mover.is_turn_ready !== currentTurn) {
            if (!this.isValidMove(room.map_type, mover.current_node, toNode)) {
                throw new Error('選択した交差点へは移動できません');
            }
            mover.pending_move_node = toNode;
            mover.pending_chat_text = isChatBlocked ? '' : (typeof chatText === 'string' ? chatText.trim().slice(0, 100) : '');
            mover.is_turn_ready = currentTurn;
            mover.last_seen_at = Date.now();
        }

        const opponent = roomPlayers.find(p => p.id !== playerId);
        if (!opponent || opponent.is_turn_ready !== currentTurn || !opponent.pending_move_node) {
            this.saveLocalData(data);
            return {
                success: true,
                waitingOpponent: true,
                currentTurn
            };
        }

        const now = Date.now();
        const elapsedSec = room.started_at ? Math.max(0, Math.floor((now - room.started_at) / 1000)) : 0;

        const playersInRoom = [mover, opponent];
        const moveRecords = {};

        for (const p of playersInRoom) {
            const fromNode = p.current_node;
            const targetNode = this.isValidMove(room.map_type, fromNode, p.pending_move_node)
                ? p.pending_move_node
                : fromNode;
            p.current_node = targetNode;
            moveRecords[p.id] = { from: fromNode, to: targetNode };

            data.moves.push({
                room_id: normId,
                player_id: p.id,
                role: p.role,
                turn: currentTurn,
                from_node: fromNode,
                to_node: targetNode,
                timestamp: now,
                elapsed_seconds: elapsedSec
            });

            if (!isChatBlocked && p.pending_chat_text) {
                data.messages.push({
                    id: 'm_' + Math.random().toString(36).substring(2, 10),
                    room_id: normId,
                    player_id: p.id,
                    role: p.role,
                    sender_name: p.name,
                    turn: currentTurn,
                    content: p.pending_chat_text,
                    sender_node_at_time: targetNode,
                    timestamp: now,
                    elapsed_seconds: elapsedSec
                });
            }

            p.pending_move_node = null;
            p.pending_chat_text = null;
            p.is_turn_ready = 0;
        }

        const victimPlayer = playersInRoom.find(p => p.role === 'victim');
        const criminalPlayer = playersInRoom.find(p => p.role === 'criminal');

        let isGameOver = false;
        let winner = null;
        let finishReason = null;

        if (victimPlayer && criminalPlayer) {
            const vm = moveRecords[victimPlayer.id];
            const cm = moveRecords[criminalPlayer.id];
            const sameNode = vm.to === cm.to;
            const swapped = vm.from !== vm.to && vm.from === cm.to && vm.to === cm.from;

            if (sameNode || swapped) {
                isGameOver = true;
                winner = 'criminal';
                finishReason = sameNode
                    ? `第${currentTurn}ターン：犯罪者が同じ交差点で被害者を確保しました！`
                    : `第${currentTurn}ターン：すれ違いざまに犯罪者に接触されました！`;
            } else if (victimPlayer.current_node === room.victim_goal_node) {
                isGameOver = true;
                winner = 'victim';
                finishReason = `第${currentTurn}ターン：被害者が目的地（安全地帯）に逃げ込みました！`;
            } else if (room.started_at && now - room.started_at >= (room.time_limit || this.TIME_LIMIT_SEC) * 1000) {
                isGameOver = true;
                winner = 'victim';
                finishReason = '制限時間逃げ切り成功！警察が到着して安全が確保されました！';
            }
        }

        if (isGameOver) {
            room.status = 'finished';
            room.ended_at = now;
            room.winner = winner;
            room.finish_reason = finishReason;
        } else {
            room.current_turn = currentTurn + 1;
        }

        this.saveLocalData(data);

        return {
            success: true,
            turnResolved: true,
            currentTurn: room.current_turn,
            isGameOver,
            winner,
            finishReason
        };
    }

    // チャット単独送信
    async sendChat(roomId, playerId, content) {
        const trimmed = typeof content === 'string' ? content.trim().slice(0, 100) : '';
        if (!trimmed) return;

        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/chat/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId: normId, playerId, content: trimmed })
            });
            if (!res.ok) throw new Error(await this.parseError(res, '送信失敗'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        const player = data.players[playerId];
        if (!room || !player || player.room_id !== normId) throw new Error('送信エラー');
        if (room.status !== 'playing') throw new Error('対戦中のみメッセージを送信できます');

        const roomPlayers = Object.values(data.players).filter(p => p.room_id === normId);
        if (roomPlayers.some(p => p.is_blocked === 1)) {
            throw new Error('ブロック済みのためメッセージを送信できません');
        }

        const now = Date.now();
        const elapsedSec = room.started_at ? Math.max(0, Math.floor((now - room.started_at) / 1000)) : 0;

        data.messages.push({
            id: 'm_' + Math.random().toString(36).substring(2, 10),
            room_id: normId,
            player_id: playerId,
            role: player.role,
            sender_name: player.name,
            turn: room.current_turn || 1,
            content: trimmed,
            sender_node_at_time: player.current_node,
            timestamp: now,
            elapsed_seconds: elapsedSec
        });

        this.saveLocalData(data);
        return { success: true };
    }

    // 被害者によるブロック＆削除（即勝利は行わず、追跡とチャットを遮断）
    async blockCriminal(roomId, playerId) {
        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/game/block`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId: normId, playerId })
            });
            if (!res.ok) throw new Error(await this.parseError(res, 'ブロック失敗'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room || room.status !== 'playing') throw new Error('対戦中のみブロックを実行できます');

        const player = data.players[playerId];
        if (!player || player.room_id !== normId || player.role !== 'victim') {
            throw new Error('被害者のみ実行可能です');
        }

        if (player.is_blocked === 1) {
            return {
                success: true,
                isBlocked: true,
                alreadyBlocked: true,
                isGameOver: false,
                winner: null,
                finishReason: null
            };
        }

        player.is_blocked = 1;
        const now = Date.now();
        const elapsedSec = room.started_at ? Math.max(0, Math.floor((now - room.started_at) / 1000)) : 0;

        const sysText = room.isAiMode
            ? '相手をブロックしました。通信追跡とチャットが遮断されました。'
            : '被害者が相手をブロックしました。以降のチャット送受信は停止されます。';

        data.messages.push({
            id: 'm_' + Math.random().toString(36).substring(2, 10),
            room_id: normId,
            player_id: 'system',
            role: 'system',
            sender_name: '防犯システム',
            turn: room.current_turn || 1,
            content: sysText,
            sender_node_at_time: '',
            timestamp: now,
            elapsed_seconds: elapsedSec
        });

        this.saveLocalData(data);
        return {
            success: true,
            isBlocked: true,
            isGameOver: false,
            winner: null,
            finishReason: null
        };
    }

    // 回線切断・退出・降伏によるゲーム終了
    async abandonGame(roomId, playerId, reason, isSurrender = false) {
        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/game/abandon`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomId: normId, playerId, reason, isSurrender })
            });
            if (!res.ok) throw new Error(await this.parseError(res, 'セッション終了エラー'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room) throw new Error('ルームが存在しません');

        if (room.status === 'finished') {
            return {
                success: true,
                alreadyFinished: true,
                winner: room.winner,
                finishReason: room.finish_reason
            };
        }
        if (room.status !== 'playing') throw new Error('ゲームがプレイ中ではありません');

        const player = data.players[playerId];
        if (!player || player.room_id !== normId) throw new Error('プレイヤーが見つかりません');
        const opponent = Object.values(data.players).find(p => p.room_id === normId && p.id !== playerId);
        const now = Date.now();

        let winner;
        let finishReason;
        if (isSurrender) {
            winner = opponent ? opponent.role : (player.role === 'victim' ? 'criminal' : 'victim');
            finishReason = reason || '相手が降伏したため勝利！';
        } else {
            winner = player.role;
            finishReason = reason || '相手の通信切断によりセッションが終了しました';
        }

        room.status = 'finished';
        room.ended_at = now;
        room.winner = winner;
        room.finish_reason = finishReason;

        this.saveLocalData(data);
        return { success: true, winner, finishReason };
    }

    // 振り返りデータ取得
    async getReviewData(roomId) {
        const normId = this.normalizeRoomId(roomId);
        if (this.isRemoteMode() && !this.isAiRoom(normId)) {
            const res = await fetch(`${this.serverUrl}/api/game/review?roomId=${encodeURIComponent(normId)}`);
            if (!res.ok) throw new Error(await this.parseError(res, '振り返りデータ取得失敗'));
            return await res.json();
        }

        const data = this.getLocalData();
        const room = data.rooms[normId];
        if (!room) throw new Error('ルームが存在しません');
        if (room.status !== 'finished') throw new Error('ゲーム終了後のみ振り返りデータを閲覧できます');

        const players = Object.values(data.players)
            .filter(p => p.room_id === normId)
            .sort((a, b) => (a.joined_at || 0) - (b.joined_at || 0));
        const moves = data.moves.filter(m => m.room_id === normId);
        const messages = data.messages.filter(m => m.room_id === normId);

        return {
            room,
            players,
            moves,
            messages
        };
    }
}

// グローバルインスタンス
if (typeof window !== 'undefined') {
    window.apiService = new ApiService();
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ApiService, LOCAL_MAP_CONFIGS };
}
