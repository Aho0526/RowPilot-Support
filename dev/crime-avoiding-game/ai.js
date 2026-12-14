/**
 * AI犯罪者ロジック (ai.js) - 強化学習 GRU-PPO (v1/v2) + ベイズ信念推論 + argmax 完全追跡モード + 状況認識型チャット
 *
 * - v2 重み (obs_dim = 5*N + 12, goal_conditioned = true) が配置されている場合は全ランダムゴールで
 *   192ユニット GRU-PPO の不完全情報推論を実行します。
 * - v1 重み (obs_dim = 4*N + 10) の場合は右下角ゴールで GRU-PPO、それ以外のゴールではベイズ信念推論を使用します。
 * - 高度な設定で決定的選択 argmax を有効にした場合は、完全追跡モードとして相手の位置と次の手を把握した
 *   厳密後退帰納法ソルバーで追跡します（ブロック実行後は追跡が遮断され逆転可能になります）。
 */

const RL_MAP_SPECS = {
    '3x3': {
        size: 4,
        trainMaxTurns: 40,
        goal: [3, 3],
        blocked: [
            [[1, 0], [2, 0]],
            [[1, 2], [2, 2]],
        ],
        weightUrl: 'ai_weights/criminal_3x3.json?v=2',
    },
    '4x4': {
        size: 5,
        trainMaxTurns: 60,
        goal: [4, 4],
        blocked: [
            [[2, 1], [2, 2]],
            [[3, 2], [3, 3]],
        ],
        weightUrl: 'ai_weights/criminal_4x4.json?v=2',
    },
    '5x5': {
        size: 6,
        trainMaxTurns: 80,
        goal: [5, 5],
        blocked: [
            [[2, 2], [3, 2]],
            [[4, 3], [4, 4]],
            [[1, 4], [2, 4]],
        ],
        weightUrl: 'ai_weights/criminal_5x5.json?v=2',
    },
};

// Python 学習環境と同一の行動順: 0=上(y-1), 1=下(y+1), 2=左(x-1), 3=右(x+1)
const RL_DIRS = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
];

// 難易度・高度な設定のデフォルト値とプリセット
const AI_SETTINGS_STORAGE_KEY = 'crime_ai_advanced_settings';

const DIFFICULTY_PARAMS = {
    normal: { temperature: 0.9, blunderProb: 0.0 },
    kids: { temperature: 3.2, blunderProb: 0.62 },
};

const DEFAULT_AI_SETTINGS = {
    engine: 'rl',              // 'rl' | 'heuristic'
    preset: 'standard',        // 'standard' | 'greedy' | 'gentle' | 'custom'
    temperature: 0.9,          // 0.10 .. 5.00
    deterministic: false,      // true のとき argmax 選択
    blunderProb: 0.0,          // 0.00 .. 0.90
    chatNearThreshold: 0.35,   // 0.10 .. 0.80
    thinkDelayMs: 900,         // 200 .. 2000
    autoKidsOverride: true,    // こどもモード時は自動でやさしめ設定を優先
};

const AI_PRESETS = {
    standard: {
        engine: 'rl',
        temperature: 0.9,
        deterministic: false,
        blunderProb: 0.0,
        chatNearThreshold: 0.35,
        thinkDelayMs: 900,
    },
    greedy: {
        engine: 'rl',
        temperature: 0.25,
        deterministic: true,
        blunderProb: 0.0,
        chatNearThreshold: 0.30,
        thinkDelayMs: 600,
    },
    gentle: {
        engine: 'rl',
        temperature: 3.2,
        deterministic: false,
        blunderProb: 0.62,
        chatNearThreshold: 0.45,
        thinkDelayMs: 1100,
    },
};

function clampNumber(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

function sanitizeAiSettings(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const engine = src.engine === 'heuristic' ? 'heuristic' : 'rl';
    const preset = ['standard', 'greedy', 'gentle', 'custom'].includes(src.preset)
        ? src.preset
        : DEFAULT_AI_SETTINGS.preset;
    return {
        engine,
        preset,
        temperature: Math.round(clampNumber(src.temperature, 0.1, 5.0, DEFAULT_AI_SETTINGS.temperature) * 100) / 100,
        deterministic: Boolean(src.deterministic),
        blunderProb: Math.round(clampNumber(src.blunderProb, 0.0, 0.9, DEFAULT_AI_SETTINGS.blunderProb) * 100) / 100,
        chatNearThreshold: Math.round(clampNumber(src.chatNearThreshold, 0.1, 0.8, DEFAULT_AI_SETTINGS.chatNearThreshold) * 100) / 100,
        thinkDelayMs: Math.round(clampNumber(src.thinkDelayMs, 200, 2000, DEFAULT_AI_SETTINGS.thinkDelayMs) / 100) * 100,
        autoKidsOverride: src.autoKidsOverride === undefined ? DEFAULT_AI_SETTINGS.autoKidsOverride : Boolean(src.autoKidsOverride),
    };
}

function sampleFromLogits(logits, validMask, temperature = 1.0, blunderProb = 0.0) {
    const validActions = [];
    for (let a = 0; a < 4; a++) {
        if (validMask[a] >= 0.5) validActions.push(a);
    }
    if (validActions.length === 0) return 0;

    if (blunderProb > 0 && Math.random() < blunderProb) {
        return validActions[Math.floor(Math.random() * validActions.length)];
    }

    if (temperature <= 0) {
        let bestA = validActions[0];
        let bestV = logits[bestA];
        for (const a of validActions) {
            if (logits[a] > bestV) {
                bestV = logits[a];
                bestA = a;
            }
        }
        return bestA;
    }

    let maxScaled = -Infinity;
    const scaled = new Float64Array(4);
    for (const a of validActions) {
        const v = logits[a] / temperature;
        scaled[a] = v;
        if (v > maxScaled) maxScaled = v;
    }

    let sumExp = 0.0;
    const probs = new Float64Array(4);
    for (const a of validActions) {
        const e = Math.exp(scaled[a] - maxScaled);
        probs[a] = e;
        sumExp += e;
    }

    let r = Math.random() * sumExp;
    for (const a of validActions) {
        r -= probs[a];
        if (r <= 0) return a;
    }
    return validActions[validActions.length - 1];
}

function decodeFloat16Base64(b64) {
    let bytes;
    if (typeof atob === 'function') {
        const bin = atob(b64);
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
    } else if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(b64, 'base64');
        bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else {
        throw new Error('Base64 decoder unavailable');
    }

    const len = bytes.byteLength >>> 1;
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
        const u16 = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
        const s = (u16 >>> 15) & 0x1;
        const e = (u16 >>> 10) & 0x1f;
        const f = u16 & 0x3ff;
        let val;
        if (e === 0) {
            val = (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
        } else if (e === 31) {
            val = f ? NaN : (s ? -Infinity : Infinity);
        } else {
            val = (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
        }
        out[i] = val;
    }
    return out;
}

class RlGridGraph {
    constructor(mapType, goalNodeId = null) {
        const normType = RL_MAP_SPECS[mapType] ? mapType : '3x3';
        const cfg = RL_MAP_SPECS[normType];
        this.mapType = normType;
        this.size = cfg.size;
        this.nNodes = this.size * this.size;
        this.maxTurns = cfg.trainMaxTurns;

        const defaultGoalIdx = this.xyToIdx(cfg.goal[0], cfg.goal[1]);
        const customGoalIdx = goalNodeId ? this.nodeIdToIdx(goalNodeId) : -1;
        this.goalIdx = customGoalIdx >= 0 ? customGoalIdx : defaultGoalIdx;
        this.goalNodeId = this.idxToNodeId(this.goalIdx);
        this.isDefaultCornerGoal = this.goalIdx === defaultGoalIdx;

        const blockedSet = new Set();
        for (const [u, v] of cfg.blocked) {
            const ui = this.xyToIdx(u[0], u[1]);
            const vi = this.xyToIdx(v[0], v[1]);
            const a = Math.min(ui, vi);
            const b = Math.max(ui, vi);
            blockedSet.add(`${a}--${b}`);
        }

        this.validMask = Array.from({ length: this.nNodes }, () => new Float32Array(4));
        this.nextNode = Array.from({ length: this.nNodes }, () => new Int32Array([-1, -1, -1, -1]));
        this.adj = Array.from({ length: this.nNodes }, () => []);

        for (let y = 0; y < this.size; y++) {
            for (let x = 0; x < this.size; x++) {
                const u = this.xyToIdx(x, y);
                for (let a = 0; a < 4; a++) {
                    const nx = x + RL_DIRS[a][0];
                    const ny = y + RL_DIRS[a][1];
                    if (nx >= 0 && nx < this.size && ny >= 0 && ny < this.size) {
                        const v = this.xyToIdx(nx, ny);
                        const key = `${Math.min(u, v)}--${Math.max(u, v)}`;
                        if (!blockedSet.has(key)) {
                            this.validMask[u][a] = 1.0;
                            this.nextNode[u][a] = v;
                            this.adj[u].push(v);
                        }
                    }
                }
            }
        }

        this.dist = Array.from({ length: this.nNodes }, () => new Int32Array(this.nNodes).fill(999));
        let maxBfs = 1;
        for (let s = 0; s < this.nNodes; s++) {
            this.dist[s][s] = 0;
            const q = [s];
            let head = 0;
            while (head < q.length) {
                const cur = q[head++];
                const nd = this.dist[s][cur] + 1;
                for (const nb of this.adj[cur]) {
                    if (this.dist[s][nb] > nd) {
                        this.dist[s][nb] = nd;
                        if (nd > maxBfs) maxBfs = nd;
                        q.push(nb);
                    }
                }
            }
        }
        this.maxBfs = maxBfs;
        this.goalDist = new Float32Array(this.nNodes);
        for (let i = 0; i < this.nNodes; i++) {
            this.goalDist[i] = this.dist[i][this.goalIdx];
        }

        // T_vic = 0.5 * T_rand + 0.5 * T_goal (現在のゴール座標に対して構築)
        const N = this.nNodes;
        this.tVic = new Float32Array(N * N);
        for (let u = 0; u < N; u++) {
            const nbs = this.adj[u];
            let best = Infinity;
            for (const v of nbs) {
                if (this.goalDist[v] < best) best = this.goalDist[v];
            }
            const bests = nbs.filter(v => this.goalDist[v] <= best + 1e-6);
            for (const v of nbs) {
                this.tVic[u * N + v] += 0.5 / nbs.length;
            }
            for (const v of bests) {
                this.tVic[u * N + v] += 0.5 / bests.length;
            }
        }
    }

    xyToIdx(x, y) {
        return y * this.size + x;
    }

    nodeIdToIdx(nodeId) {
        const m = /^node_(\d+)_(\d+)$/.exec(nodeId || '');
        if (!m) return -1;
        const x = Number(m[1]);
        const y = Number(m[2]);
        if (x < 0 || x >= this.size || y < 0 || y >= this.size) return -1;
        return this.xyToIdx(x, y);
    }

    idxToNodeId(idx) {
        const x = idx % this.size;
        const y = Math.floor(idx / this.size);
        return `node_${x}_${y}`;
    }

    actionBetween(fromIdx, toIdx) {
        for (let a = 0; a < 4; a++) {
            if (this.nextNode[fromIdx][a] === toIdx) return a;
        }
        return -1;
    }

    beliefUpdate(belief, fromIdx, toIdx) {
        const N = this.nNodes;
        const post = new Float32Array(N);
        for (let i = 0; i < N; i++) {
            const bi = belief[i];
            if (bi === 0) continue;
            const rowOff = i * N;
            for (let j = 0; j < N; j++) {
                post[j] += bi * this.tVic[rowOff + j];
            }
        }
        const corr = belief[toIdx] * this.tVic[toIdx * N + fromIdx];
        post[fromIdx] -= corr;
        post[toIdx] = 0.0;

        let sum = 0.0;
        for (let j = 0; j < N; j++) {
            if (post[j] < 0.0) post[j] = 0.0;
            sum += post[j];
        }
        if (sum < 1e-8) {
            sum = 0.0;
            for (let j = 0; j < N; j++) {
                post[j] = j === toIdx ? 0.0 : 1.0;
                sum += post[j];
            }
        }
        for (let j = 0; j < N; j++) {
            post[j] /= sum;
        }
        return post;
    }

    buildObs(ownPos, oppStart, visited, prevAct, belief, turnIdx) {
        const N = this.nNodes;
        const S = this.size - 1;
        const obs = new Float32Array(4 * N + 10);

        obs[ownPos] = 1.0;
        obs[N + oppStart] = 1.0;
        for (let i = 0; i < N; i++) {
            obs[2 * N + i] = Math.min(1.0, Math.max(0.0, visited[i] / 3.0));
            obs[3 * N + i] = belief[i];
        }

        const base = 4 * N;
        obs[base + 0] = (ownPos % this.size) / S;
        obs[base + 1] = Math.floor(ownPos / this.size) / S;
        obs[base + 2] = (oppStart % this.size) / S;
        obs[base + 3] = Math.floor(oppStart / this.size) / S;
        obs[base + 4] = Math.min(1.5, turnIdx / this.maxTurns);
        obs[base + 5] = this.dist[ownPos][this.goalIdx] / this.maxBfs;

        if (prevAct >= 0 && prevAct < 4) {
            obs[base + 6 + prevAct] = 1.0;
        }
        return obs;
    }

    // v2 ランダムゴール対応観測ベクトル: 5*N + 12 次元（train_ai_colab.ipynb と完全一致）
    buildObsV2(ownPos, oppStart, visited, prevAct, belief, turnIdx) {
        const N = this.nNodes;
        const S = this.size - 1;
        const obs = new Float32Array(5 * N + 12);

        obs[ownPos] = 1.0;
        obs[N + oppStart] = 1.0;
        for (let i = 0; i < N; i++) {
            obs[2 * N + i] = Math.min(1.0, Math.max(0.0, visited[i] / 3.0));
            obs[3 * N + i] = belief[i];
        }
        obs[4 * N + this.goalIdx] = 1.0;

        const base = 5 * N;
        obs[base + 0] = (ownPos % this.size) / S;
        obs[base + 1] = Math.floor(ownPos / this.size) / S;
        obs[base + 2] = (oppStart % this.size) / S;
        obs[base + 3] = Math.floor(oppStart / this.size) / S;
        obs[base + 4] = (this.goalIdx % this.size) / S;
        obs[base + 5] = Math.floor(this.goalIdx / this.size) / S;
        obs[base + 6] = Math.min(1.5, turnIdx / this.maxTurns);
        obs[base + 7] = this.dist[ownPos][this.goalIdx] / this.maxBfs;

        if (prevAct >= 0 && prevAct < 4) {
            obs[base + 8 + prevAct] = 1.0;
        }
        return obs;
    }

    // 厳密後退帰納法: 被害者の移動 v -> v2 を見てから犯罪者が c -> c2 を選ぶ条件で、
    // 任意の逃走戦略に対して捕獲を強制できる最小ターン数 winTurns[v][c] を計算する
    getPerfectTrackingTable() {
        if (this._perfectWinTurns) return this._perfectWinTurns;

        const N = this.nNodes;
        const INF = 999;
        const winTurns = Array.from({ length: N }, () => new Int16Array(N).fill(INF));

        let changed = true;
        let iter = 0;
        while (changed && iter < 64) {
            changed = false;
            iter++;
            for (let v = 0; v < N; v++) {
                if (v === this.goalIdx) continue;
                const vMoves = this.adj[v];
                for (let c = 0; c < N; c++) {
                    if (v === c) continue;
                    const cMoves = this.adj[c];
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
                            if (v2 === this.goalIdx) continue;
                            const sub = winTurns[v2][c2];
                            if (sub + 1 < bestForCrim) {
                                bestForCrim = sub + 1;
                            }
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

        this._perfectWinTurns = winTurns;
        return winTurns;
    }

    // 完全追跡モードの厳密最適手を選出（vCurIdx -> vNextIdx の移動に対する犯罪者 cCurIdx の応答）
    choosePerfectTrackingMove(vCurIdx, vNextIdx, cCurIdx) {
        const cMoves = this.adj[cCurIdx];
        if (!cMoves || cMoves.length === 0) {
            return { toIdx: cCurIdx, captureInTurns: null, guaranteed: false };
        }

        // 1. 今ターンで即捕獲できる手（同マス到達またはすれ違い）を最優先
        for (let i = 0; i < cMoves.length; i++) {
            const c2 = cMoves[i];
            if (c2 === vNextIdx || (vCurIdx !== vNextIdx && vCurIdx === c2 && vNextIdx === cCurIdx)) {
                return { toIdx: c2, captureInTurns: 1, guaranteed: true };
            }
        }

        const winTurns = this.getPerfectTrackingTable();
        const INF = 999;
        let bestC2 = cMoves[0];
        let bestWin = INF;
        let bestDistV = INF;
        let bestDistG = INF;

        for (let i = 0; i < cMoves.length; i++) {
            const c2 = cMoves[i];
            const w = vNextIdx >= 0 ? winTurns[vNextIdx][c2] : INF;
            const dV = vNextIdx >= 0 ? this.dist[c2][vNextIdx] : INF;
            const dG = this.dist[c2][this.goalIdx];

            if (
                w < bestWin ||
                (w === bestWin && dV < bestDistV) ||
                (w === bestWin && dV === bestDistV && dG < bestDistG)
            ) {
                bestC2 = c2;
                bestWin = w;
                bestDistV = dV;
                bestDistG = dG;
            }
        }

        const guaranteed = bestWin < INF;
        return {
            toIdx: bestC2,
            captureInTurns: guaranteed ? (bestWin + 1) : null,
            guaranteed,
        };
    }
}

class RecurrentActorRuntime {
    constructor(rawModel, meta = {}) {
        this.obsDim = rawModel.obs_dim;
        this.hiddenDim = rawModel.hidden_dim;
        this.version = Number(meta.version || rawModel.version || 1);
        this.goalConditioned = Boolean(meta.goal_conditioned || rawModel.goal_conditioned);
        this.fcW = decodeFloat16Base64(rawModel.fc_w.f16_b64);
        this.fcB = decodeFloat16Base64(rawModel.fc_b.f16_b64);
        this.gruWIh = decodeFloat16Base64(rawModel.gru_w_ih.f16_b64);
        this.gruWHh = decodeFloat16Base64(rawModel.gru_w_hh.f16_b64);
        this.gruBIh = decodeFloat16Base64(rawModel.gru_b_ih.f16_b64);
        this.gruBHh = decodeFloat16Base64(rawModel.gru_b_hh.f16_b64);
        this.piW = decodeFloat16Base64(rawModel.pi_w.f16_b64);
        this.piB = decodeFloat16Base64(rawModel.pi_b.f16_b64);
    }

    isV2ForGraph(graph) {
        return this.obsDim === 5 * graph.nNodes + 12;
    }

    supportsGraph(graph) {
        if (!graph) return false;
        if (this.isV2ForGraph(graph)) return true;
        return this.obsDim === 4 * graph.nNodes + 10 && graph.isDefaultCornerGoal;
    }

    buildObsForGraph(graph, ownPos, oppStart, visited, prevAct, belief, turnIdx) {
        if (this.isV2ForGraph(graph)) {
            return graph.buildObsV2(ownPos, oppStart, visited, prevAct, belief, turnIdx);
        }
        return graph.buildObs(ownPos, oppStart, visited, prevAct, belief, turnIdx);
    }

    initHidden() {
        return new Float32Array(this.hiddenDim);
    }

    forward(obs, h, validMask) {
        const D = this.obsDim;
        const H = this.hiddenDim;

        const x = new Float32Array(H);
        for (let i = 0; i < H; i++) {
            let s = this.fcB[i];
            const row = i * D;
            for (let j = 0; j < D; j++) {
                s += this.fcW[row + j] * obs[j];
            }
            x[i] = s > 0.0 ? s : 0.0;
        }

        const gi = new Float32Array(3 * H);
        const gh = new Float32Array(3 * H);
        for (let i = 0; i < 3 * H; i++) {
            let si = this.gruBIh[i];
            let sh = this.gruBHh[i];
            const row = i * H;
            for (let j = 0; j < H; j++) {
                si += this.gruWIh[row + j] * x[j];
                sh += this.gruWHh[row + j] * h[j];
            }
            gi[i] = si;
            gh[i] = sh;
        }

        const hNext = new Float32Array(H);
        for (let i = 0; i < H; i++) {
            const r = 1.0 / (1.0 + Math.exp(-(gi[i] + gh[i])));
            const z = 1.0 / (1.0 + Math.exp(-(gi[H + i] + gh[H + i])));
            const n = Math.tanh(gi[2 * H + i] + r * gh[2 * H + i]);
            hNext[i] = (1.0 - z) * n + z * h[i];
        }

        const logits = new Float32Array(4);
        for (let a = 0; a < 4; a++) {
            if (validMask[a] < 0.5) {
                logits[a] = -1e9;
                continue;
            }
            let s = this.piB[a];
            const row = a * H;
            for (let j = 0; j < H; j++) {
                s += this.piW[row + j] * hNext[j];
            }
            logits[a] = s;
        }
        return { logits, hNext };
    }

    sampleAction(logits, validMask, temperature = 1.0, blunderProb = 0.0) {
        return sampleFromLogits(logits, validMask, temperature, blunderProb);
    }
}

// 各マップの実在施設とおおよその座標比率（嘘見破り・ブラフ生成用）
const AI_LANDMARK_ZONES = {
    residential: {
        '3x3': [
            { name: 'コンビニ', kids: 'コンビニ', rx: 0.5, ry: 0.15, keys: ['コンビニ'] },
            { name: '北東の公園', kids: 'こうえん', rx: 0.85, ry: 0.15, keys: ['公園', 'こうえん'] },
            { name: '川の橋', kids: 'かわのはし', rx: 0.15, ry: 0.5, keys: ['橋', 'はし', '川', 'かわ'] },
            { name: '学校', kids: 'がっこう', rx: 0.15, ry: 0.85, keys: ['学校', 'がっこう'] },
            { name: '畑', kids: 'はたけ', rx: 0.85, ry: 0.5, keys: ['畑', 'はたけ', '菜園'] },
            { name: '芝生広場', kids: 'ひろば', rx: 0.5, ry: 0.85, keys: ['広場', 'ひろば'] },
        ],
        '4x4': [
            { name: 'コンビニ', kids: 'コンビニ', rx: 0.35, ry: 0.15, keys: ['コンビニ'] },
            { name: '公園', kids: 'こうえん', rx: 0.65, ry: 0.15, keys: ['公園', 'こうえん'] },
            { name: '川の橋', kids: 'かわのはし', rx: 0.15, ry: 0.35, keys: ['橋', 'はし', '川', 'かわ'] },
            { name: '学校', kids: 'がっこう', rx: 0.65, ry: 0.65, keys: ['学校', 'がっこう'] },
            { name: 'アヒルの池', kids: 'いけ', rx: 0.65, ry: 0.88, keys: ['池', 'いけ', 'アヒル'] },
            { name: '畑', kids: 'はたけ', rx: 0.88, ry: 0.35, keys: ['畑', 'はたけ'] },
        ],
        '5x5': [
            { name: 'コンビニ', kids: 'コンビニ', rx: 0.3, ry: 0.15, keys: ['コンビニ'] },
            { name: '公園', kids: 'こうえん', rx: 0.5, ry: 0.15, keys: ['公園', 'こうえん'] },
            { name: '学校', kids: 'がっこう', rx: 0.5, ry: 0.35, keys: ['学校', 'がっこう'] },
            { name: '川の橋', kids: 'かわのはし', rx: 0.3, ry: 0.88, keys: ['橋', 'はし', '川', 'かわ'] },
            { name: 'カフェ', kids: 'カフェ', rx: 0.12, ry: 0.7, keys: ['カフェ'] },
            { name: 'アヒルの池', kids: 'いけ', rx: 0.5, ry: 0.7, keys: ['池', 'いけ'] },
        ],
    },
    night_town: {
        '3x3': [
            { name: 'コンビニ', kids: 'コンビニ', rx: 0.5, ry: 0.15, keys: ['コンビニ'] },
            { name: '噴水公園', kids: 'ふんすいこうえん', rx: 0.85, ry: 0.15, keys: ['噴水', 'ふんすい', '公園', 'こうえん'] },
            { name: '中央のビル', kids: 'おおきいビル', rx: 0.5, ry: 0.5, keys: ['ビル', 'タワー'] },
            { name: '川の橋', kids: 'かわのはし', rx: 0.15, ry: 0.5, keys: ['橋', 'はし', '川', 'かわ'] },
            { name: '工事現場', kids: 'こうじげんば', rx: 0.5, ry: 0.85, keys: ['工事', 'こうじ'] },
            { name: '和風屋敷', kids: 'おおきないえ', rx: 0.15, ry: 0.85, keys: ['屋敷', 'やしき', 'おおきないえ'] },
        ],
        '4x4': [
            { name: 'コンビニ', kids: 'コンビニ', rx: 0.35, ry: 0.15, keys: ['コンビニ'] },
            { name: '噴水公園', kids: 'ふんすいこうえん', rx: 0.65, ry: 0.15, keys: ['噴水', 'ふんすい', '公園', 'こうえん'] },
            { name: '川の橋', kids: 'かわのはし', rx: 0.15, ry: 0.35, keys: ['橋', 'はし', '川', 'かわ'] },
            { name: '工事現場', kids: 'こうじげんば', rx: 0.35, ry: 0.65, keys: ['工事', 'こうじ'] },
            { name: 'ゲーム街', kids: 'ゲームセンター', rx: 0.15, ry: 0.88, keys: ['ゲーム', '繁華街'] },
            { name: 'ホテル', kids: 'ホテル', rx: 0.88, ry: 0.88, keys: ['ホテル'] },
        ],
        '5x5': [
            { name: 'コンビニ', kids: 'コンビニ', rx: 0.3, ry: 0.15, keys: ['コンビニ'] },
            { name: '噴水公園', kids: 'ふんすいこうえん', rx: 0.5, ry: 0.15, keys: ['噴水', 'ふんすい', '公園', 'こうえん'] },
            { name: '中央タワー', kids: 'タワー', rx: 0.5, ry: 0.5, keys: ['タワー', 'ビル'] },
            { name: '川の橋', kids: 'かわのはし', rx: 0.15, ry: 0.5, keys: ['橋', 'はし', '川', 'かわ'] },
            { name: '競技場', kids: 'グラウンド', rx: 0.88, ry: 0.35, keys: ['競技場', 'グラウンド', 'スタジアム'] },
            { name: 'モール', kids: 'モール', rx: 0.88, ry: 0.5, keys: ['モール', 'ショッピング'] },
        ],
    },
};

class AiCriminal {
    constructor() {
        this.roomId = null;
        this.aiId = null;
        this.active = false;
        this.checkTimer = null;
        this.thinkTimer = null;
        this.replyTimers = new Set();
        this.isThinking = false;

        this.modelCache = {};
        this.graphCache = {};
        this.loadingPromises = {};
        this.failedModels = new Set();
        this.hasLoadFailure = false;
        this.nnSession = null;
        this.chatState = this.createEmptyChatState(null);
        this.settings = this.loadSettings();
    }

    createEmptyChatState(roomId) {
        return {
            roomId,
            usedChats: new Set(),
            recentChats: [],
            prevNearProb2: 0.0,
            prevDistToVictim: null,
            lastTurnSpoken: 0,
        };
    }

    ensureChatState(roomId) {
        if (!this.chatState || this.chatState.roomId !== roomId) {
            this.chatState = this.createEmptyChatState(roomId);
        }
        return this.chatState;
    }

    normalizeMapType(mapType) {
        return RL_MAP_SPECS[mapType] ? mapType : '3x3';
    }

    loadSettings() {
        try {
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
                if (raw) return sanitizeAiSettings(JSON.parse(raw));
            }
        } catch (e) {
            // 読み込み失敗時はデフォルト値を使用
        }
        return { ...DEFAULT_AI_SETTINGS };
    }

    saveSettings() {
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
            }
        } catch (e) {
            // ストレージ書き込み不可環境ではメモリ上のみ保持
        }
    }

    getSettings() {
        return { ...this.settings };
    }

    detectMatchingPreset(s) {
        for (const [name, p] of Object.entries(AI_PRESETS)) {
            if (
                s.engine === p.engine &&
                s.deterministic === p.deterministic &&
                Math.abs(s.temperature - p.temperature) < 0.001 &&
                Math.abs(s.blunderProb - p.blunderProb) < 0.001 &&
                Math.abs(s.chatNearThreshold - p.chatNearThreshold) < 0.001 &&
                s.thinkDelayMs === p.thinkDelayMs
            ) {
                return name;
            }
        }
        return 'custom';
    }

    notifySettingsChanged() {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('aiSettingsChanged', { detail: this.getSettings() }));
        }
    }

    updateSettings(patch) {
        const merged = sanitizeAiSettings({ ...this.settings, ...(patch || {}) });
        if (patch && patch.engine === 'rl') {
            this.hasLoadFailure = false;
        }
        if (!patch || !patch.preset || patch.preset === 'custom') {
            merged.preset = this.detectMatchingPreset(merged);
        }
        this.settings = merged;
        this.saveSettings();
        this.notifySettingsChanged();
        return this.getSettings();
    }

    applyPreset(presetName) {
        const p = AI_PRESETS[presetName];
        if (!p) return this.getSettings();
        return this.updateSettings({ ...p, preset: presetName });
    }

    resetSettings() {
        this.settings = { ...DEFAULT_AI_SETTINGS };
        this.saveSettings();
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('aiSettingsChanged', { detail: this.getSettings() }));
        }
        return this.getSettings();
    }

    getEffectiveConfig(isKids) {
        const s = this.settings;
        const useKidsOverride = Boolean(isKids) && s.autoKidsOverride;
        return {
            engine: s.engine,
            temperature: useKidsOverride ? DIFFICULTY_PARAMS.kids.temperature : s.temperature,
            deterministic: useKidsOverride ? false : s.deterministic,
            blunderProb: useKidsOverride ? DIFFICULTY_PARAMS.kids.blunderProb : s.blunderProb,
            chatNearThreshold: s.chatNearThreshold,
            thinkDelayMs: s.thinkDelayMs,
            isKidsOverridden: useKidsOverride,
        };
    }

    isPerfectTrackingActive(isKids) {
        const eff = this.getEffectiveConfig(isKids);
        return eff.engine === 'rl' && eff.deterministic === true;
    }

    getLoadedModels() {
        return Object.keys(this.modelCache);
    }

    hasLoadedV2Model() {
        return Object.values(this.modelCache).some(m => m && (m.goalConditioned || m.version >= 2));
    }

    getGraph(mapType, goalNodeId = null) {
        const norm = this.normalizeMapType(mapType);
        const cacheKey = `${norm}::${goalNodeId || 'default'}`;
        if (!this.graphCache[cacheKey]) {
            this.graphCache[cacheKey] = new RlGridGraph(norm, goalNodeId);
        }
        return this.graphCache[cacheKey];
    }

    async ensureModelLoaded(mapType) {
        const norm = this.normalizeMapType(mapType);
        if (this.modelCache[norm]) return this.modelCache[norm];
        if (this.loadingPromises[norm]) return this.loadingPromises[norm];

        const url = RL_MAP_SPECS[norm].weightUrl;
        this.loadingPromises[norm] = fetch(url)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then(json => {
                const raw = json.criminal || json;
                const runtime = new RecurrentActorRuntime(raw, {
                    version: json.version,
                    goal_conditioned: json.goal_conditioned,
                });
                this.modelCache[norm] = runtime;
                this.failedModels.delete(norm);
                this.hasLoadFailure = false;
                this.notifySettingsChanged();
                return runtime;
            })
            .catch(err => {
                console.warn(`RL weight load failed (${norm}), falling back to Bayesian/heuristic:`, err);
                this.failedModels.add(norm);
                this.hasLoadFailure = true;
                this.notifySettingsChanged();
                return null;
            })
            .finally(() => {
                delete this.loadingPromises[norm];
            });

        return this.loadingPromises[norm];
    }

    start(roomId) {
        this.stop();
        this.roomId = roomId;
        this.aiId = window.apiService ? window.apiService.getAiPlayerId(roomId) : `ai_${roomId}`;
        this.active = true;
        this.isThinking = false;
        this.nnSession = null;
        this.chatState = this.createEmptyChatState(roomId);

        if (window.apiService && this.settings.engine === 'rl') {
            const data = window.apiService.getLocalData();
            const room = data.rooms && data.rooms[roomId];
            if (room) {
                this.ensureModelLoaded(room.map_type);
            }
        }

        this.checkTimer = setInterval(() => {
            this.checkTurnReady();
        }, 600);
    }

    stop() {
        this.active = false;
        this.isThinking = false;
        this.roomId = null;
        this.aiId = null;
        this.nnSession = null;

        if (this.checkTimer) {
            clearInterval(this.checkTimer);
            this.checkTimer = null;
        }
        if (this.thinkTimer) {
            clearTimeout(this.thinkTimer);
            this.thinkTimer = null;
        }
        for (const t of this.replyTimers) {
            clearTimeout(t);
        }
        this.replyTimers.clear();
    }

    findPlayers(data, roomId) {
        const list = Object.values(data.players || {}).filter(p => p.room_id === roomId);
        const victimPlayer = list.find(p => p.role === 'victim');
        const aiPlayer = (this.aiId && data.players[this.aiId]?.room_id === roomId)
            ? data.players[this.aiId]
            : list.find(p => p.role === 'criminal');
        return { victimPlayer, aiPlayer };
    }

    resolveStartIndices(data, room, graph, victimPlayer, aiPlayer) {
        let vStartNode = room.start_nodes && room.start_nodes.victim;
        let cStartNode = room.start_nodes && room.start_nodes.criminal;

        if ((!vStartNode || !cStartNode) && Array.isArray(data.moves)) {
            const roomMoves = data.moves.filter(m => m.room_id === room.id && m.turn === 0);
            const vm0 = roomMoves.find(m => m.role === 'victim');
            const cm0 = roomMoves.find(m => m.role === 'criminal');
            if (!vStartNode && vm0) vStartNode = vm0.to_node;
            if (!cStartNode && cm0) cStartNode = cm0.to_node;
        }

        const vIdx = graph.nodeIdToIdx(vStartNode || victimPlayer.current_node);
        const cIdx = graph.nodeIdToIdx(cStartNode || aiPlayer.current_node);
        return {
            vStartIdx: vIdx >= 0 ? vIdx : 0,
            cStartIdx: cIdx >= 0 ? cIdx : graph.nNodes - 2,
        };
    }

    // ベイズ信念分布および（対応重みがあれば）GRU隠れ状態を同期
    syncNeuralSession(data, room, model, graph, victimPlayer, aiPlayer, currentTurn) {
        const canUseNeural = Boolean(model && model.supportsGraph(graph));

        if (
            !this.nnSession ||
            this.nnSession.roomId !== room.id ||
            this.nnSession.mapType !== graph.mapType ||
            this.nnSession.goalIdx !== graph.goalIdx ||
            (canUseNeural && !this.nnSession.hidden)
        ) {
            const { vStartIdx, cStartIdx } = this.resolveStartIndices(data, room, graph, victimPlayer, aiPlayer);
            const visited = new Float32Array(graph.nNodes);
            visited[cStartIdx] = 1.0;
            const belief = new Float32Array(graph.nNodes);
            belief[vStartIdx] = 1.0;

            this.nnSession = {
                roomId: room.id,
                mapType: graph.mapType,
                goalIdx: graph.goalIdx,
                cPos: cStartIdx,
                vStart: vStartIdx,
                visited,
                belief,
                prevAct: -1,
                turnIdx: 0,
                hidden: canUseNeural ? model.initHidden() : null,
                pendingStep: null,
            };

            // リロード復帰時: 過去の確定移動から belief と隠れ状態を復元
            if (currentTurn > 1 && Array.isArray(data.moves)) {
                const crimMoves = data.moves
                    .filter(m => m.room_id === room.id && m.role === 'criminal' && m.turn >= 1 && m.turn < currentTurn)
                    .sort((a, b) => a.turn - b.turn);
                for (const mv of crimMoves) {
                    const fromIdx = graph.nodeIdToIdx(mv.from_node);
                    const toIdx = graph.nodeIdToIdx(mv.to_node);
                    if (fromIdx < 0 || toIdx < 0) continue;
                    const act = graph.actionBetween(fromIdx, toIdx);
                    if (canUseNeural && this.nnSession.hidden) {
                        const obs = model.buildObsForGraph(
                            graph,
                            this.nnSession.cPos,
                            this.nnSession.vStart,
                            this.nnSession.visited,
                            this.nnSession.prevAct,
                            this.nnSession.belief,
                            this.nnSession.turnIdx
                        );
                        const { hNext } = model.forward(obs, this.nnSession.hidden, graph.validMask[this.nnSession.cPos]);
                        this.nnSession.hidden = hNext;
                    }
                    this.nnSession.belief = graph.beliefUpdate(this.nnSession.belief, fromIdx, toIdx);
                    this.nnSession.cPos = toIdx;
                    this.nnSession.visited[toIdx] += 1.0;
                    this.nnSession.prevAct = act;
                    this.nnSession.turnIdx += 1;
                }
            }
        } else if (this.nnSession.pendingStep && this.nnSession.pendingStep.turn < currentTurn) {
            const step = this.nnSession.pendingStep;
            this.nnSession.belief = graph.beliefUpdate(this.nnSession.belief, step.fromIdx, step.toIdx);
            this.nnSession.cPos = step.toIdx;
            this.nnSession.visited[step.toIdx] += 1.0;
            this.nnSession.prevAct = step.act;
            this.nnSession.turnIdx += 1;
            this.nnSession.pendingStep = null;
        }

        const actualIdx = graph.nodeIdToIdx(aiPlayer.current_node);
        if (actualIdx >= 0 && this.nnSession.cPos !== actualIdx) {
            this.nnSession.cPos = actualIdx;
        }

        return this.nnSession;
    }

    // ランダムゴール向け: 被害者の実座標を見ずに信念分布 belief だけで行動スコアを計算
    computeBayesianLogits(graph, cPos, belief, visited) {
        const N = graph.nNodes;
        const mask = graph.validMask[cPos];
        const logits = new Float32Array(4).fill(-1e9);

        // 被害者の次ターン予測分布 nextBelief = belief * T_vic
        const nextBelief = new Float32Array(N);
        let goalThreat = 0.0;
        for (let u = 0; u < N; u++) {
            const bu = belief[u];
            if (bu <= 1e-8) continue;
            if (graph.dist[u][graph.goalIdx] <= 2) {
                goalThreat += bu;
            }
            const off = u * N;
            for (let v = 0; v < N; v++) {
                const tv = graph.tVic[off + v];
                if (tv > 0) nextBelief[v] += bu * tv;
            }
        }

        const curGoalDist = graph.dist[cPos][graph.goalIdx];

        for (let a = 0; a < 4; a++) {
            if (mask[a] < 0.5) continue;
            const toIdx = graph.nextNode[cPos][a];
            if (toIdx < 0) continue;

            // 1. 直接接触 + すれ違い接触の期待確率
            const sameNodeProb = nextBelief[toIdx];
            const swapProb = belief[toIdx] * graph.tVic[toIdx * N + cPos];
            const captureProb = sameNodeProb + swapProb;

            // 2. 次ターン被害者分布への期待距離（短いほど高スコア）
            let expDist = 0.0;
            let adjProb = 0.0;
            for (let v = 0; v < N; v++) {
                const pv = nextBelief[v];
                if (pv <= 1e-8) continue;
                const d = graph.dist[toIdx][v];
                expDist += pv * d;
                if (d === 1) adjProb += pv;
            }

            // 3. ゴール迫近時の先回りインターセプト評価
            const nextGoalDist = graph.dist[toIdx][graph.goalIdx];
            const goalIntercept = (curGoalDist - nextGoalDist) * (0.45 + 1.35 * goalThreat);
            const goalGuardBonus = (goalThreat >= 0.35 && nextGoalDist <= 1) ? 0.55 : 0.0;

            // 4. 同じマスへの過度な滞留を抑制
            const revisitPenalty = Math.min(0.6, visited[toIdx] * 0.14);

            logits[a] = (captureProb * 7.5)
                + (adjProb * 1.4)
                - (expDist * 0.95)
                + goalIntercept
                + goalGuardBonus
                - revisitPenalty;
        }

        return logits;
    }

    estimateNearbyProb(graph, cPos, belief) {
        let prob = 0.0;
        for (let u = 0; u < graph.nNodes; u++) {
            if (graph.dist[cPos][u] <= 2) {
                prob += belief[u];
            }
        }
        return prob;
    }

    // 盤面情勢メトリクスを解析（RL時は完全不完全情報、Heuristic時は距離ベース）
    analyzeSituation(graph, cPos, belief, room, victimPlayer, effective, currentTurn) {
        const N = graph.nNodes;
        const aiDistToGoal = graph.dist[cPos][graph.goalIdx];
        const useBeliefOnly = effective.engine === 'rl' && Boolean(belief);

        if (useBeliefOnly) {
            let nearProb1 = 0.0;
            let nearProb2 = 0.0;
            let goalReachProb = 0.0;
            let topIdx = 0;
            let topProb = -1;

            for (let u = 0; u < N; u++) {
                const p = belief[u];
                if (p > topProb) {
                    topProb = p;
                    topIdx = u;
                }
                const dAI = graph.dist[cPos][u];
                if (dAI <= 1) nearProb1 += p;
                if (dAI <= 2) nearProb2 += p;
                if (graph.dist[u][graph.goalIdx] <= 2) goalReachProb += p;
            }

            const topNeighbors = graph.adj[topIdx] || [];
            const topDistToAI = graph.dist[cPos][topIdx];
            const safeEscapes = topNeighbors.filter(nb => graph.dist[cPos][nb] > topDistToAI).length;

            return {
                mode: 'belief',
                nearProb1,
                nearProb2,
                goalReachProb,
                aiDistToGoal,
                topIdx,
                topProb,
                safeEscapes,
                victimDistToGoal: graph.dist[topIdx][graph.goalIdx],
                distToVictim: topDistToAI,
                currentTurn,
            };
        }

        // Heuristic モード時
        const vIdx = graph.nodeIdToIdx(victimPlayer.current_node);
        const distToVictim = vIdx >= 0 ? graph.dist[cPos][vIdx] : 4;
        const victimDistToGoal = vIdx >= 0 ? graph.dist[vIdx][graph.goalIdx] : 4;
        const vNeighbors = vIdx >= 0 ? (graph.adj[vIdx] || []) : [];
        const safeEscapes = vNeighbors.filter(nb => graph.dist[cPos][nb] > distToVictim).length;

        return {
            mode: 'heuristic',
            nearProb1: distToVictim <= 1 ? 1.0 : 0.0,
            nearProb2: distToVictim <= 2 ? 1.0 : 0.0,
            goalReachProb: victimDistToGoal <= 2 ? 1.0 : 0.0,
            aiDistToGoal,
            topIdx: vIdx >= 0 ? vIdx : 0,
            topProb: 1.0,
            safeEscapes,
            victimDistToGoal,
            distToVictim,
            currentTurn,
        };
    }

    getLandmarkZones(mapType, mapTheme) {
        const themeKey = (mapTheme === 'night_town' || mapTheme === 'night') ? 'night_town' : 'residential';
        const sizeKey = RL_MAP_SPECS[mapType] ? mapType : '3x3';
        return (AI_LANDMARK_ZONES[themeKey] && AI_LANDMARK_ZONES[themeKey][sizeKey]) || AI_LANDMARK_ZONES.residential['3x3'];
    }

    // 指定座標に最も近い実在施設名を取得
    getNearestLandmark(graph, nodeIdx, mapType, mapTheme, isKids) {
        const zones = this.getLandmarkZones(mapType, mapTheme);
        if (!zones || zones.length === 0 || nodeIdx < 0) return isKids ? 'かど' : '交差点';
        const maxCoord = Math.max(1, graph.size - 1);
        const nx = (nodeIdx % graph.size) / maxCoord;
        const ny = Math.floor(nodeIdx / graph.size) / maxCoord;
        let best = zones[0];
        let bestDist = Infinity;
        for (const z of zones) {
            const d = Math.hypot(z.rx - nx, z.ry - ny);
            if (d < bestDist) {
                bestDist = d;
                best = z;
            }
        }
        return isKids ? best.kids : best.name;
    }

    // 完全追跡モード専用チャット（相手の実位置と次移動を見抜いた不気味なセリフ）
    generatePerfectTrackingChat(room, graph, vNextIdx, captureInTurns, currentTurn, isKids) {
        const mapType = this.normalizeMapType(room.map_type);
        const mapTheme = room.map_theme || 'residential';
        const targetLandmark = this.getNearestLandmark(graph, vNextIdx, mapType, mapTheme, isKids);

        let pool;
        if (isKids) {
            if (captureInTurns === 1) {
                pool = [
                    'もう にげられないよ。つぎの かどで まってるからね',
                    'そっちに まがるって わかってたよ。もう めのまえだ',
                    'にげみちは ゼロだよ。いま ちょうど はちあわせだね',
                ];
            } else if (captureInTurns === 2) {
                pool = [
                    'そっちへ まがると おもったよ。にげみちは もう ふさいだよ',
                    `いま ${targetLandmark}の ちかくに いるでしょ？もう にがさないよ`,
                    'どこへ にげても むだよ、あと すこしで おいつくからね',
                ];
            } else if (currentTurn === 1) {
                pool = [
                    `${targetLandmark}の ほうへ うごいたね。ぜんぶ みえてるよ`,
                    'どの みちを えらんでも さきまわり できる ばしょなんだよね',
                    'かくれても むだよ、きみの うごきは さいしょから みえてるんだ',
                ];
            } else {
                pool = [
                    `いま ${targetLandmark}の ちかくに むかってるでしょ？おみとおしだよ`,
                    'そっちの かどを まがったね。ゴールには いかせないよ',
                    'どんな ルートを えらんでも おいつけるよ。そのまま あるいてて',
                    `${targetLandmark}の あたり、いま とおってるよね？すぐ そこだよ`,
                ];
            }
        } else {
            if (captureInTurns === 1) {
                pool = [
                    'もう逃げられないよ。次の角で待ってるからね',
                    'そっちに曲がるってわかってたよ。もう目の前だ',
                    '残念、逃げ道はゼロだよ。今ちょうど鉢合わせだね',
                ];
            } else if (captureInTurns === 2) {
                pool = [
                    'そっちへ曲がると思ったよ。逃げ道はもう塞いだよ',
                    `いま${targetLandmark}の近くにいるでしょ？もう逃がさないよ`,
                    'どこへ逃げても無駄だよ、あと一歩で追いつくからね',
                ];
            } else if (currentTurn === 1) {
                pool = [
                    `${targetLandmark}の方へ動いたね。最初から全部お見通しだよ`,
                    'どの道を選んでも、こっちが先回りできる配置なんだよね',
                    '隠れても無駄だよ、君の足取りは最初から見えているんだ',
                ];
            } else {
                pool = [
                    `いま${targetLandmark}の近くに向かってるでしょ？全部お見通しだよ`,
                    'そっちの角を曲がったね。そのままゴールには行かせないよ',
                    'どんなルートを選んでも追いつけるよ。そのまま歩いてて',
                    `${targetLandmark}のあたり、今通ってるよね？すぐそこまで来てるよ`,
                ];
            }
        }

        return this.pickUniqueLine(room.id, pool);
    }

    // AIの現在地から遠い実在施設をブラフ先として選ぶ
    pickBluffLandmark(graph, cPos, mapType, mapTheme, isKids, seedOffset = 0) {
        const zones = this.getLandmarkZones(mapType, mapTheme);
        const maxCoord = Math.max(1, graph.size - 1);
        const ax = (cPos % graph.size) / maxCoord;
        const ay = Math.floor(cPos / graph.size) / maxCoord;

        const ranked = zones
            .map(z => ({
                z,
                d: Math.hypot(z.rx - ax, z.ry - ay),
            }))
            .sort((a, b) => b.d - a.d);

        const farPool = ranked.slice(0, Math.min(3, ranked.length));
        const chosen = farPool[seedOffset % farPool.length].z;
        return isKids ? chosen.kids : chosen.name;
    }

    // 同一試合内のセリフ重複を避けて1件選出
    pickUniqueLine(roomId, candidates) {
        const state = this.ensureChatState(roomId);
        const list = (candidates || []).filter(Boolean);
        if (list.length === 0) return '';

        const unused = list.filter(line => !state.usedChats.has(line));
        let chosen;
        if (unused.length > 0) {
            chosen = unused[Math.floor(Math.random() * unused.length)];
        } else {
            const notRecent = list.filter(line => !state.recentChats.includes(line));
            const fallbackPool = notRecent.length > 0 ? notRecent : list;
            chosen = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
        }

        state.usedChats.add(chosen);
        state.recentChats.push(chosen);
        if (state.recentChats.length > 5) {
            state.recentChats.shift();
        }
        return chosen;
    }

    // ターンごとの状況認識チャット生成
    generateTurnChat(room, graph, cPos, belief, victimPlayer, effective, currentTurn, isKids) {
        const state = this.ensureChatState(room.id);
        const sit = this.analyzeSituation(graph, cPos, belief, room, victimPlayer, effective, currentTurn);
        const prevNear = state.prevNearProb2 || 0.0;
        const probDelta = sit.nearProb2 - prevNear;

        const mapType = this.normalizeMapType(room.map_type);
        const mapTheme = room.map_theme || 'residential';
        const isNight = mapTheme === 'night_town' || mapTheme === 'night';
        const bluff1 = this.pickBluffLandmark(graph, cPos, mapType, mapTheme, isKids, currentTurn);
        const bluff2 = this.pickBluffLandmark(graph, cPos, mapType, mapTheme, isKids, currentTurn + 1);

        // 1. 盤面情勢カテゴリの厳格判定
        let category = 'deceptive';

        const trulyCornered = sit.mode === 'belief'
            ? ((sit.nearProb1 >= 0.45 || sit.nearProb2 >= 0.72) && (sit.aiDistToGoal <= 2 || sit.goalReachProb < 0.35))
            : (sit.distToVictim <= 2 && sit.victimDistToGoal >= 2 && (sit.aiDistToGoal <= sit.victimDistToGoal || sit.distToVictim === 1));

        const urgentGoalThreat = sit.mode === 'belief'
            ? (sit.goalReachProb >= 0.45 && sit.nearProb1 < 0.35)
            : (sit.victimDistToGoal <= 2 && sit.distToVictim >= 2);

        const closingIn = sit.nearProb2 >= effective.chatNearThreshold && probDelta >= -0.05;
        const losingTrack = currentTurn >= 3 && (probDelta <= -0.10 || sit.nearProb2 < 0.18);

        if (trulyCornered) {
            category = 'cornered';
        } else if (urgentGoalThreat) {
            category = 'urgent_goal';
        } else if (closingIn) {
            category = 'closing_in';
        } else if (currentTurn <= 2) {
            category = 'opening';
        } else if (losingTrack) {
            category = 'losing_track';
        } else {
            category = 'deceptive';
        }

        // 次ターン比較用に情勢を記憶
        state.prevNearProb2 = sit.nearProb2;
        state.prevDistToVictim = sit.distToVictim;
        state.lastTurnSpoken = currentTurn;

        let pool = [];
        if (isKids) {
            if (category === 'cornered') {
                pool = [
                    'すぐ そこの かどに いるでしょ？もう にげられないよ',
                    'まわりみち しても むだよ、すぐ そばに いるからね',
                    'にげみちは もう ないよ。そのまま まってて',
                    'やっと おいついたかも…すぐ そこに いるよね？',
                ];
            } else if (category === 'urgent_goal') {
                pool = [
                    'ちょっと まって！そっちは あぶないから もどって！',
                    'ゴールの ほうに いくのは やめたほうが いいよ、はなしがあるんだ',
                    'まって、すぐ おわる はなしだから とまってよ',
                    'そっちの みちは あぶないひとが いるらしいよ、こっちへ きて',
                ];
            } else if (category === 'closing_in') {
                pool = [
                    'だんだん ちかくに きてる きがするな…',
                    'さっき そっちの ほうで あしおとが きこえたよ',
                    'かどを まがる かげが みえた きがするんだけどな',
                    'あと すこしで あえそうな きがするよ',
                ];
            } else if (category === 'losing_track') {
                pool = [
                    'あれ、べつの みちに まがった？いま どのへん？',
                    `ぼくは ${bluff1}の あたりで まよっちゃったよ。きみは どこ？`,
                    'みうしなっちゃったな…ちかくに なにが みえる？',
                    'さっきと ちがう ほうこうに いったでしょ？おしえてよ',
                ];
            } else if (category === 'opening') {
                pool = [
                    `いま ${bluff1}の ちかくに いるよ。そっちは だいじょうぶ？`,
                    'あやしいひとじゃ ないから あんしんして！たすけに いくよ',
                    `${bluff2}の まえで まってるね。いっしょに いこう！`,
                    isNight
                        ? 'くらい みちが おおいから ひとりだと あぶないよ、いまどこ？'
                        : 'ちかくに こわいひとが いるらしいよ。いま どこに いるの？',
                ];
            } else {
                pool = [
                    `${bluff1}の まえを とおりすぎたよ。きみは どこ？`,
                    `ぜんぜん ちがう ${bluff2}の ほうに きちゃったみたい`,
                    'つうこうどめが あって とおまわり してるよ。そっちは どう？',
                    'なにか めじるしに なるもの みえる？そこまで むかうよ',
                ];
            }
        } else {
            if (category === 'cornered') {
                pool = [
                    'すぐそこの角にいるでしょ？もう逃げられないよ',
                    '回り道しても無駄だよ、すぐそばまで来てるからね',
                    '逃げ道はもう塞いだよ。そのまま待ってて',
                    'ようやく追いついたかも…すぐそこにいるよね？',
                ];
            } else if (category === 'urgent_goal') {
                pool = [
                    'ちょっと待って！そっちの道は危ないから戻った方がいいよ',
                    'ゴールの方へ行かなくていいよ、大事な話があるんだ',
                    '待って、すぐ終わる用事だから少しだけ止まってよ',
                    'そっちに不審な人がいるって聞いたよ、反対側へ来て',
                ];
            } else if (category === 'closing_in') {
                pool = [
                    'だんだん近づいている気がするな…',
                    'さっきそっちの方から足音が聞こえたよ',
                    '角を曲がる影が見えた気がするんだけどな',
                    'あと少しで合流できそうな気がするよ',
                ];
            } else if (category === 'losing_track') {
                pool = [
                    'あれ、別の道に曲がった？今どのへんにいるの？',
                    `こっちは${bluff1}のあたりで迷ってしまったよ。君はどこ？`,
                    '見失っちゃったな…周りに何が見えるか教えてよ',
                    'さっきと違う方向へ進んだでしょ？どこに向かってるの？',
                ];
            } else if (category === 'opening') {
                pool = [
                    `いま${bluff1}の近くにいるよ。そっちは安全？`,
                    '怪しい者じゃないから安心して！助けに行くよ',
                    `${bluff2}の前で待ってるね。そこで合流しよう！`,
                    isNight
                        ? '暗い道が多いから一人だと危ないよ。今どこにいるの？'
                        : '近くに危ない人がいるらしいから気をつけて。今どのへん？',
                ];
            } else {
                pool = [
                    `${bluff1}の前を通り過ぎたところだよ。君はどこ？`,
                    `全然ちがう${bluff2}の方に来ちゃったみたい`,
                    '通行止めがあって遠回りしてるよ。そっちの道は通れる？',
                    '何か目印になる建物は見える？そこまで迎えに行くよ',
                ];
            }
        }

        return this.pickUniqueLine(room.id, pool);
    }

    // プレイヤー発言テキストを解析し、施設嘘見破りや文脈応答を生成
    generateReplyToPlayerChat(room, graph, cPos, belief, playerText, isKids, perfectTrackingVictimNode = null) {
        const text = (playerText || '').trim();
        const mapType = this.normalizeMapType(room.map_type);
        const mapTheme = room.map_theme || 'residential';
        const zones = this.getLandmarkZones(mapType, mapTheme);
        const bluff = this.pickBluffLandmark(graph, cPos, mapType, mapTheme, isKids, text.length + 2);

        const maxCoord = Math.max(1, graph.size - 1);
        const ax = (cPos % graph.size) / maxCoord;
        const ay = Math.floor(cPos / graph.size) / maxCoord;

        const vTrueIdx = perfectTrackingVictimNode ? graph.nodeIdToIdx(perfectTrackingVictimNode) : -1;
        const isPerfectTracking = vTrueIdx >= 0;

        // 1. プレイヤーが実在施設に言及した場合、AI現在地・信念分布と照合して嘘見破り・揺さぶり
        const mentionedZone = zones.find(z => z.keys.some(k => text.includes(k)));
        if (mentionedZone) {
            const label = isKids ? mentionedZone.kids : mentionedZone.name;

            // 完全追跡モード時は真の居場所と照合して100%正確に嘘を見抜く
            if (isPerfectTracking) {
                const vx = (vTrueIdx % graph.size) / maxCoord;
                const vy = Math.floor(vTrueIdx / graph.size) / maxCoord;
                const victimNearMentioned = Math.hypot(mentionedZone.rx - vx, mentionedZone.ry - vy) <= 0.36;
                const trueLandmark = this.getNearestLandmark(graph, vTrueIdx, mapType, mapTheme, isKids);

                if (!victimNearMentioned) {
                    return this.pickUniqueLine(room.id, isKids ? [
                        `ウソついても むだよ、ほんとうは ${trueLandmark}の ちかくに いるでしょ？`,
                        `${label}なんて ウソだね、さっきから ${trueLandmark}の ほうに いるの しってるよ`,
                    ] : [
                        `嘘ついても無駄だよ、本当は${trueLandmark}の近くにいるでしょ？`,
                        `${label}なんて嘘だね、さっきから${trueLandmark}の方にいるの知ってるよ`,
                    ]);
                }

                return this.pickUniqueLine(room.id, isKids ? [
                    `しょうじきだね、たしかに ${label}の ちかくだね。いますぐ いくよ`,
                    `うん、${label}の あたりに いるのは わかってるよ。にげられないからね`,
                ] : [
                    `正直でいいね、たしかに${label}の近くだね。今すぐ行くよ`,
                    `うん、${label}の辺りにいるのはわかってるよ。もう逃げられないからね`,
                ]);
            }

            const aiNearMentioned = Math.hypot(mentionedZone.rx - ax, mentionedZone.ry - ay) <= 0.34;

            // 信念分布におけるその施設周辺の存在確率
            let zoneBelief = 0.0;
            if (belief) {
                for (let u = 0; u < graph.nNodes; u++) {
                    const ux = (u % graph.size) / maxCoord;
                    const uy = Math.floor(u / graph.size) / maxCoord;
                    if (Math.hypot(mentionedZone.rx - ux, mentionedZone.ry - uy) <= 0.42) {
                        zoneBelief += belief[u];
                    }
                }
            }

            if (aiNearMentioned) {
                return this.pickUniqueLine(room.id, isKids ? [
                    `え、いま ${label}の ちかくを みてるけど だれも いないよ？ウソついてるでしょ`,
                    `${label}の まえに いるけど みあたらないよ…ほんとうは どこに いるの？`,
                ] : [
                    `え、今ちょうど${label}の近くを見てるけど誰もいないよ？嘘ついてるでしょ`,
                    `${label}の前を確認したけど見当たらないよ…本当はどこにいるの？`,
                ]);
            }

            if (belief && zoneBelief < 0.14) {
                return this.pickUniqueLine(room.id, isKids ? [
                    `ほんとうに ${label}の ちかく？はんたいがわに いるきが するんだけどな…`,
                    `わざと ${label}って いって だまそうと してない？`,
                ] : [
                    `本当に${label}の近く？反対側にいる気がするんだけどな…`,
                    `わざと${label}と言って別の方向へ誘導しようとしてない？`,
                ]);
            }

            return this.pickUniqueLine(room.id, isKids ? [
                `やっぱり ${label}の あたりなんだね！すぐ そっちへ いくよ`,
                `わかった、${label}の ちかくで そのまま まっててね`,
            ] : [
                `やっぱり${label}の辺りなんだね！すぐそっちへ向かうよ`,
                `わかった、${label}の近くでそのまま待っててね`,
            ]);
        }

        // 2. 拒絶・警戒への誘い出し返し
        if (/行かない|いかない|会えない|あえない|怖い|こわい|知らない|しらない|ついてこないで|やめて|いや|だめ|無理|むり/.test(text)) {
            return this.pickUniqueLine(room.id, isKids ? [
                'こわがらなくて だいじょうぶだよ、わるいひとじゃ ないから',
                'おとしものを とどけたいだけ なんだよ。ちょっとだけ あえない？',
                'すぐ おわるから しんぱいしないで。やさしい おにいさんだよ',
            ] : [
                '怖がらなくて大丈夫だよ、本当に怪しい者じゃないから',
                '落とし物を届けたいだけなんだ。少しだけ会えない？',
                'すぐ終わる話だから心配しないで、味方だよ',
            ]);
        }

        // 3. 居場所の質問へのブラフ返し（完全追跡時は居場所バレを匂わせる）
        if (/どこ|いま|場所|ばしょ|どのへん|\?|？/.test(text)) {
            if (isPerfectTracking) {
                const trueLandmark = this.getNearestLandmark(graph, vTrueIdx, mapType, mapTheme, isKids);
                return this.pickUniqueLine(room.id, isKids ? [
                    `ぼくの ばしょより、${trueLandmark}の ちかくに いる きみの ほうが あぶないかもね`,
                    `${trueLandmark}の ほうから すぐ そこに むかってるよ。まっててね`,
                ] : [
                    `こっちの居場所より、${trueLandmark}の近くにいる君の方が危ないかもね`,
                    `${trueLandmark}の方へ一直線に向かってるよ。もうすぐ追いつくからね`,
                ]);
            }
            return this.pickUniqueLine(room.id, isKids ? [
                `いま ${bluff}の ちかくを あるいてるよ。きみは どこ？`,
                `${bluff}の まえで ひとやすみ してるところだよ。そっちは？`,
                'ちょっと まよっちゃってね…いまの ばしょ、しゃしんで おくってよ',
            ] : [
                `いま${bluff}の近くを歩いてるよ。君はどこにいるの？`,
                `${bluff}の前を通りかかったところだよ。そっちはどのへん？`,
                'ちょっと道に迷ってしまってね…目印の写真を送ってくれない？',
            ]);
        }

        // 4. 通行止めへの共感返し
        if (/通行止め|つうこうどめ|遠回り|とおまわり|工事|こうじ/.test(text)) {
            return this.pickUniqueLine(room.id, isKids ? [
                'あそこの つうこうどめ、とおまわりになって たいへんだよね',
                'ぼくも ちょうど まわりみち してるところだよ。どっちへ まがったの？',
            ] : [
                'あそこの通行止め、遠回りになって厄介だよね',
                'こっちもちょうど迂回路を歩いてるよ。どっち側へ回ったの？',
            ]);
        }

        // 5. ゴール・逃走宣言への牽制
        if (/ゴール|安全|あんぜん|着く|つく|着きそう|つきそう|逃げ|にげ/.test(text)) {
            return this.pickUniqueLine(room.id, isKids ? [
                'ほんとうに そっちへ むかえてる？さきまわり してるかもよ',
                'まだ ゆだん しないほうが いいよ、すぐ ちかくに いるかもね',
            ] : [
                '本当にたどり着けると思ってる？先回りしてるかもしれないよ',
                'まだ油断しない方がいいよ、すぐ近くに潜んでいるかもね',
            ]);
        }

        // 6. 一般的な文脈応答
        return this.pickUniqueLine(room.id, isKids ? [
            'そうなんだ、いま まわりに なにが みえるの？',
            `こっちは ${bluff}の ほうから むかってるよ、まっててね`,
            'だいじょうぶ？こまったことが あったら いつでも たよってね',
            'きみの ばしょが わかれば すぐ たすけに いけるのに',
        ] : [
            'そうなんだ、今周りに何か目印になるものは見える？',
            `こっちは${bluff}の方から向かってるよ、そのまま待ってて`,
            '大丈夫？困ったことがあればすぐ助けに行くからね',
            '居場所さえわかればすぐ合流できるのにな',
        ]);
    }

    async checkTurnReady() {
        if (!this.active || !this.roomId || this.isThinking) return;

        const targetRoomId = this.roomId;
        const data = window.apiService.getLocalData();
        const room = data.rooms[targetRoomId];
        if (!room || room.status !== 'playing') {
            this.stop();
            return;
        }

        const { victimPlayer, aiPlayer } = this.findPlayers(data, targetRoomId);
        if (!victimPlayer || !aiPlayer) return;

        const currentTurn = room.current_turn || 1;
        if (victimPlayer.is_turn_ready === currentTurn && aiPlayer.is_turn_ready !== currentTurn) {
            this.isThinking = true;
            const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
            const delayMs = this.getEffectiveConfig(isKids).thinkDelayMs;
            this.thinkTimer = setTimeout(async () => {
                this.thinkTimer = null;
                try {
                    if (!this.active || this.roomId !== targetRoomId) return;
                    await this.executeAiTurn(targetRoomId);
                } catch (err) {
                    console.error('AI turn error:', err);
                } finally {
                    this.isThinking = false;
                }
            }, delayMs);
        }
    }

    async executeAiTurn(targetRoomId) {
        if (!this.active || this.roomId !== targetRoomId) return;

        const data = window.apiService.getLocalData();
        const room = data.rooms[targetRoomId];
        if (!room || room.status !== 'playing') {
            this.stop();
            return;
        }

        const { victimPlayer, aiPlayer } = this.findPlayers(data, targetRoomId);
        if (!victimPlayer || !aiPlayer) return;
        const currentTurn = room.current_turn || 1;
        if (victimPlayer.is_turn_ready !== currentTurn || aiPlayer.is_turn_ready === currentTurn) return;

        const isVictimBlocked = victimPlayer.is_blocked === 1;
        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
        const effective = this.getEffectiveConfig(isKids);
        const validMoves = window.mapManager.getValidMoves(aiPlayer.current_node);
        if (!validMoves || validMoves.length === 0) return;

        const mapType = this.normalizeMapType(room.map_type);
        const graph = this.getGraph(mapType, room.victim_goal_node);
        const isPerfectTrackingNow = !isVictimBlocked && this.isPerfectTrackingActive(isKids);

        // 途中から argmax を有効にした場合も種明かし対象として記録
        if (isPerfectTrackingNow && !room.is_perfect_tracking) {
            room.is_perfect_tracking = true;
            window.apiService.saveLocalData(data);
        }

        // RL 選択時は v2 ランダムゴール対応重みも含めてロードを試行（完全追跡時は不要だがキャッシュ用に並行読込可）
        const model = (!isPerfectTrackingNow && effective.engine === 'rl')
            ? await this.ensureModelLoaded(mapType)
            : null;

        if (!this.active || this.roomId !== targetRoomId) return;

        let nextNode = null;
        let session = null;
        let perfectTrackingInfo = null;

        if (isPerfectTrackingNow) {
            // 完全追跡モード (argmax): 相手の実位置と提出済みの次移動先を把握し、厳密後退帰納法で100%捕獲へ追い込む
            const cCurIdx = graph.nodeIdToIdx(aiPlayer.current_node);
            const vCurIdx = graph.nodeIdToIdx(victimPlayer.current_node);
            const vNextIdx = graph.nodeIdToIdx(victimPlayer.pending_move_node || victimPlayer.current_node);

            if (cCurIdx >= 0 && vCurIdx >= 0 && vNextIdx >= 0) {
                const choice = graph.choosePerfectTrackingMove(vCurIdx, vNextIdx, cCurIdx);
                const candidateId = graph.idxToNodeId(choice.toIdx);
                if (validMoves.includes(candidateId)) {
                    nextNode = candidateId;
                    perfectTrackingInfo = {
                        vNextIdx,
                        captureInTurns: choice.captureInTurns,
                        guaranteed: choice.guaranteed,
                    };
                }
            }
        } else if (!isVictimBlocked && effective.engine === 'rl') {
            session = this.syncNeuralSession(data, room, model, graph, victimPlayer, aiPlayer, currentTurn);
            const mask = graph.validMask[session.cPos];
            const tempArg = effective.deterministic ? 0.0 : effective.temperature;

            if (model && model.supportsGraph(graph) && session.hidden) {
                // Colab 学習済み GRU-PPO (v2 全ゴール対応 / v1 右下角対応) による不完全情報推論
                const obs = model.buildObsForGraph(
                    graph,
                    session.cPos,
                    session.vStart,
                    session.visited,
                    session.prevAct,
                    session.belief,
                    session.turnIdx
                );
                const { logits, hNext } = model.forward(obs, session.hidden, mask);
                const act = model.sampleAction(logits, mask, tempArg, effective.blunderProb);
                const toIdx = graph.nextNode[session.cPos][act];
                if (toIdx >= 0) {
                    const candidateId = graph.idxToNodeId(toIdx);
                    if (validMoves.includes(candidateId)) {
                        nextNode = candidateId;
                        session.hidden = hNext;
                        session.pendingStep = { turn: currentTurn, fromIdx: session.cPos, toIdx, act };
                    }
                }
            } else {
                // ランダムゴール向けフォールバック: 実際のゴール座標に対する不完全情報ベイズ信念先回り推論
                const logits = this.computeBayesianLogits(graph, session.cPos, session.belief, session.visited);
                const act = sampleFromLogits(logits, mask, tempArg, effective.blunderProb);
                const toIdx = graph.nextNode[session.cPos][act];
                if (toIdx >= 0) {
                    const candidateId = graph.idxToNodeId(toIdx);
                    if (validMoves.includes(candidateId)) {
                        nextNode = candidateId;
                        session.pendingStep = { turn: currentTurn, fromIdx: session.cPos, toIdx, act };
                    }
                }
            }
        }

        if (!nextNode) {
            if (!isVictimBlocked) {
                // 従来ロジック: 被害者追跡 + ゴール接近時はゴール手前への先回りも織り交ぜる
                if (effective.blunderProb > 0 && Math.random() < effective.blunderProb) {
                    nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
                } else {
                    const goalNode = room.victim_goal_node;
                    const vDistToGoal = goalNode ? window.mapManager.getDistance(victimPlayer.current_node, goalNode) : Infinity;
                    const aiDistToGoal = goalNode ? window.mapManager.getDistance(aiPlayer.current_node, goalNode) : Infinity;
                    const targetNode = (goalNode && vDistToGoal <= 2 && aiDistToGoal <= vDistToGoal + 1)
                        ? goalNode
                        : victimPlayer.current_node;
                    const shortestPath = window.mapManager.getShortestPath(aiPlayer.current_node, targetNode);
                    if (shortestPath && shortestPath.length > 1) {
                        nextNode = shortestPath[1];
                    } else {
                        nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
                    }
                }
            } else {
                // ブロック後: 追跡通信が遮断され位置を見失うため、被害者から離れる方向を優先して探索
                const currentDist = window.mapManager.getDistance(aiPlayer.current_node, victimPlayer.current_node);
                let maxDist = -1;
                let awayMoves = [];

                for (const move of validMoves) {
                    const dist = window.mapManager.getDistance(move, victimPlayer.current_node);
                    if (dist > maxDist) {
                        maxDist = dist;
                        awayMoves = [move];
                    } else if (dist === maxDist) {
                        awayMoves.push(move);
                    }
                }

                if (awayMoves.length > 0 && maxDist >= currentDist) {
                    nextNode = awayMoves[Math.floor(Math.random() * awayMoves.length)];
                } else {
                    nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
                }
            }
        }

        // ブロック済みならチャットも遮断して送信しない
        let chatText = '';
        if (!isVictimBlocked) {
            if (perfectTrackingInfo) {
                chatText = this.generatePerfectTrackingChat(
                    room,
                    graph,
                    perfectTrackingInfo.vNextIdx,
                    perfectTrackingInfo.captureInTurns,
                    currentTurn,
                    isKids
                );
            } else {
                const cPosIdx = session ? session.cPos : graph.nodeIdToIdx(aiPlayer.current_node);
                chatText = this.generateTurnChat(
                    room,
                    graph,
                    cPosIdx >= 0 ? cPosIdx : 0,
                    session ? session.belief : null,
                    victimPlayer,
                    effective,
                    currentTurn,
                    isKids
                );
            }
        }

        await window.apiService.submitTurnAction(targetRoomId, aiPlayer.id, nextNode, chatText);

        if (this.active && window.gameManager) {
            window.gameManager.syncGameState();
        }
    }

    async onPlayerChat(playerText) {
        if (!this.active || !this.roomId) return;

        const targetRoomId = this.roomId;
        const data = window.apiService.getLocalData();
        const { victimPlayer } = this.findPlayers(data, targetRoomId);
        if (!victimPlayer || victimPlayer.is_blocked === 1) return;

        const timerId = setTimeout(async () => {
            this.replyTimers.delete(timerId);
            if (!this.active || this.roomId !== targetRoomId) return;

            const currentData = window.apiService.getLocalData();
            const room = currentData.rooms[targetRoomId];
            if (!room || room.status !== 'playing') return;

            const { victimPlayer: currentVictim, aiPlayer } = this.findPlayers(currentData, targetRoomId);
            if (!currentVictim || !aiPlayer || currentVictim.is_blocked === 1) return;

            const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
            const mapType = this.normalizeMapType(room.map_type);
            const graph = this.getGraph(mapType, room.victim_goal_node);
            const cPosIdx = graph.nodeIdToIdx(aiPlayer.current_node);
            const belief = (this.nnSession && this.nnSession.roomId === room.id && this.nnSession.goalIdx === graph.goalIdx)
                ? this.nnSession.belief
                : null;

            const isPerfectTrackingNow = this.isPerfectTrackingActive(isKids);
            const reply = this.generateReplyToPlayerChat(
                room,
                graph,
                cPosIdx >= 0 ? cPosIdx : 0,
                belief,
                playerText,
                isKids,
                isPerfectTrackingNow ? currentVictim.current_node : null
            );

            try {
                await window.apiService.sendChat(targetRoomId, aiPlayer.id, reply);
                if (this.active && window.gameManager) {
                    window.gameManager.syncGameState();
                }
            } catch (e) {
                // ブロック直後や終了直後の競合は無視
            }
        }, 1100);

        this.replyTimers.add(timerId);
    }
}

// グローバルインスタンス
if (typeof window !== 'undefined') {
    window.aiCriminal = new AiCriminal();
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        RlGridGraph,
        RecurrentActorRuntime,
        decodeFloat16Base64,
        DIFFICULTY_PARAMS,
        DEFAULT_AI_SETTINGS,
        AI_PRESETS,
        sanitizeAiSettings,
        AiCriminal,
    };
}
