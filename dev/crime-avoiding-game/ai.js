/**
 * AI犯罪者ロジック (ai.js) - 強化学習 GRU-PPO 推論エンジン搭載版
 *
 * - Colab で学習した不完全情報 Recurrent Actor (192ユニット GRU) をブラウザ上で直接推論します。
 * - 開始時に公開される初期位置と自身の移動履歴・非接触事実からのベイズ信念分布 (belief) のみを用い、
 *   ゲーム開始後は被害者の実座標を一切参照せずに先回り・待ち伏せを行います。
 * - こどもモード時はソフトマックス温度とランダム行動率を引き上げて難易度を緩和します。
 * - ブロック実行後は追跡が遮断されて見失い、チャット送信も停止します。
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
        weightUrl: 'ai_weights/criminal_3x3.json',
    },
    '4x4': {
        size: 5,
        trainMaxTurns: 60,
        goal: [4, 4],
        blocked: [
            [[2, 1], [2, 2]],
            [[3, 2], [3, 3]],
        ],
        weightUrl: 'ai_weights/criminal_4x4.json',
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
        weightUrl: 'ai_weights/criminal_5x5.json',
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
    constructor(mapType) {
        const normType = RL_MAP_SPECS[mapType] ? mapType : '3x3';
        const cfg = RL_MAP_SPECS[normType];
        this.mapType = normType;
        this.size = cfg.size;
        this.nNodes = this.size * this.size;
        this.maxTurns = cfg.trainMaxTurns;
        this.goalIdx = this.xyToIdx(cfg.goal[0], cfg.goal[1]);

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

        // T_vic = 0.5 * T_rand + 0.5 * T_goal (colab_train_all.py Cell 2 と完全一致)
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
}

class RecurrentActorRuntime {
    constructor(rawModel) {
        this.obsDim = rawModel.obs_dim;
        this.hiddenDim = rawModel.hidden_dim;
        this.fcW = decodeFloat16Base64(rawModel.fc_w.f16_b64);
        this.fcB = decodeFloat16Base64(rawModel.fc_b.f16_b64);
        this.gruWIh = decodeFloat16Base64(rawModel.gru_w_ih.f16_b64);
        this.gruWHh = decodeFloat16Base64(rawModel.gru_w_hh.f16_b64);
        this.gruBIh = decodeFloat16Base64(rawModel.gru_b_ih.f16_b64);
        this.gruBHh = decodeFloat16Base64(rawModel.gru_b_hh.f16_b64);
        this.piW = decodeFloat16Base64(rawModel.pi_w.f16_b64);
        this.piB = decodeFloat16Base64(rawModel.pi_b.f16_b64);
    }

    initHidden() {
        return new Float32Array(this.hiddenDim);
    }

    forward(obs, h, validMask) {
        const D = this.obsDim;
        const H = this.hiddenDim;

        // 1. x = ReLU(fc_w @ obs + fc_b)
        const x = new Float32Array(H);
        for (let i = 0; i < H; i++) {
            let s = this.fcB[i];
            const row = i * D;
            for (let j = 0; j < D; j++) {
                s += this.fcW[row + j] * obs[j];
            }
            x[i] = s > 0.0 ? s : 0.0;
        }

        // 2. PyTorch GRUCell: gates [reset(r), update(z), new(n)]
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

        // 3. logits = pi_w @ hNext + pi_b (masked)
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
}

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
        this.settings = this.loadSettings();

        this.residentialDeceptiveChats = [
            'いま北の公園のあたりにいるよ。そっちは安全？',
            '全然別の方向に来ちゃったみたい。どこにいるの？',
            '怪しい者じゃないから安心して！助けに行くよ。',
            'コンビニの前で待ってるね。合流しよう！',
            '川の橋を渡ったところだよ。君はどこ？',
            '大丈夫？近くに危ない人がいるらしいから気をつけて。',
            '学校の近くを歩いてるよ。そっちは大丈夫？'
        ];

        this.nightDeceptiveChats = [
            'いま噴水公園のあたりにいるよ。そっちは安全？',
            '全然別の方向に来ちゃったみたい。どこにいるの？',
            '怪しい者じゃないから安心して！助けに行くよ。',
            'コンビニの前で待ってるね。合流しよう！',
            '川の橋を渡ったところだよ。君はどこ？',
            '大丈夫？暗い道が多いから気をつけてね。',
            '工事現場の近くで回り道してるよ。君はどこ？'
        ];

        this.chasingChats = [
            '足音が聞こえる気がするな…',
            'そっちに向かってるよ、すぐ着くからね。',
            'もう逃げられないよ。',
            'すぐそばまで来てるはずなんだけどな。'
        ];

        this.kidsResidentialDeceptiveChats = [
            'いま きたの こうえんの ちかくに いるよ。そっちは だいじょうぶ？',
            'ぜんぜん ちがう ほうこうに きちゃった。どこに いるの？',
            'あやしいひとじゃ ないから あんしんして！たすけに いくよ。',
            'コンビニの まえで まってるね。いっしょに いこう！',
            'かわの はしを わたったよ。きみは どこ？',
            'だいじょうぶ？ちかくに こわいひとが いるらしいから きをつけてね。',
            'がっこうの ちかくを あるいてるよ。そっちは だいじょうぶ？'
        ];

        this.kidsNightDeceptiveChats = [
            'いま ふんすいこうえんの ちかくに いるよ。そっちは だいじょうぶ？',
            'ぜんぜん ちがう ほうこうに きちゃった。どこに いるの？',
            'あやしいひとじゃ ないから あんしんして！たすけに いくよ。',
            'コンビニの まえで まってるね。いっしょに いこう！',
            'かわの はしを わたったよ。きみは どこ？',
            'だいじょうぶ？くらい みちが おおいから きをつけてね。',
            'こうじげんばの ちかくで まわりみち してるよ。きみは どこ？'
        ];

        this.kidsChasingChats = [
            'あしおとが きこえる きがするな…',
            'そっちに むかってるよ。すぐ つくからね。',
            'もう にげられないよ。',
            'すぐ ちかくに きてるはずなんだけどな。'
        ];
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

    getLoadedModels() {
        return Object.keys(this.modelCache);
    }

    getGraph(mapType) {
        const norm = this.normalizeMapType(mapType);
        if (!this.graphCache[norm]) {
            this.graphCache[norm] = new RlGridGraph(norm);
        }
        return this.graphCache[norm];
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
                const runtime = new RecurrentActorRuntime(raw);
                this.modelCache[norm] = runtime;
                this.failedModels.delete(norm);
                this.hasLoadFailure = false;
                this.notifySettingsChanged();
                return runtime;
            })
            .catch(err => {
                console.warn(`RL weight load failed (${norm}), falling back to heuristic:`, err);
                this.failedModels.add(norm);
                this.hasLoadFailure = true;
                if (this.settings.engine === 'rl') {
                    this.updateSettings({ engine: 'heuristic' });
                } else {
                    this.notifySettingsChanged();
                }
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

        // ルームのマップ種別に対応する学習済み重みを事前ロード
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

    syncNeuralSession(data, room, model, graph, victimPlayer, aiPlayer, currentTurn) {
        if (!this.nnSession || this.nnSession.roomId !== room.id || this.nnSession.mapType !== graph.mapType) {
            const { vStartIdx, cStartIdx } = this.resolveStartIndices(data, room, graph, victimPlayer, aiPlayer);
            const visited = new Float32Array(graph.nNodes);
            visited[cStartIdx] = 1.0;
            const belief = new Float32Array(graph.nNodes);
            belief[vStartIdx] = 1.0;

            this.nnSession = {
                roomId: room.id,
                mapType: graph.mapType,
                cPos: cStartIdx,
                vStart: vStartIdx,
                visited,
                belief,
                prevAct: -1,
                turnIdx: 0,
                hidden: model.initHidden(),
                pendingStep: null,
            };

            // リロード復帰時: data.moves から確定済みの過去ターン (1 .. currentTurn-1) を順番に再生して隠れ状態を復元
            if (currentTurn > 1 && Array.isArray(data.moves)) {
                const crimMoves = data.moves
                    .filter(m => m.room_id === room.id && m.role === 'criminal' && m.turn >= 1 && m.turn < currentTurn)
                    .sort((a, b) => a.turn - b.turn);
                for (const mv of crimMoves) {
                    const fromIdx = graph.nodeIdToIdx(mv.from_node);
                    const toIdx = graph.nodeIdToIdx(mv.to_node);
                    if (fromIdx < 0 || toIdx < 0) continue;
                    const act = graph.actionBetween(fromIdx, toIdx);
                    const obs = graph.buildObs(
                        this.nnSession.cPos,
                        this.nnSession.vStart,
                        this.nnSession.visited,
                        this.nnSession.prevAct,
                        this.nnSession.belief,
                        this.nnSession.turnIdx
                    );
                    const { hNext } = model.forward(obs, this.nnSession.hidden, graph.validMask[this.nnSession.cPos]);
                    this.nnSession.hidden = hNext;
                    this.nnSession.belief = graph.beliefUpdate(this.nnSession.belief, fromIdx, toIdx);
                    this.nnSession.cPos = toIdx;
                    this.nnSession.visited[toIdx] += 1.0;
                    this.nnSession.prevAct = act;
                    this.nnSession.turnIdx += 1;
                }
            }
        } else if (this.nnSession.pendingStep && this.nnSession.pendingStep.turn < currentTurn) {
            // 直前ターンが接触なしで解決されたので、belief・訪問回数・座標を1ステップ進める
            const step = this.nnSession.pendingStep;
            this.nnSession.belief = graph.beliefUpdate(this.nnSession.belief, step.fromIdx, step.toIdx);
            this.nnSession.cPos = step.toIdx;
            this.nnSession.visited[step.toIdx] += 1.0;
            this.nnSession.prevAct = step.act;
            this.nnSession.turnIdx += 1;
            this.nnSession.pendingStep = null;
        }

        // 万が一実座標とズレた場合の安全同期
        const actualIdx = graph.nodeIdToIdx(aiPlayer.current_node);
        if (actualIdx >= 0 && this.nnSession.cPos !== actualIdx) {
            this.nnSession.cPos = actualIdx;
        }

        return this.nnSession;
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
        const graph = this.getGraph(mapType);
        const model = effective.engine === 'rl' ? await this.ensureModelLoaded(mapType) : null;

        // 非同期ロード待機中に状態が変わっていないか再確認
        if (!this.active || this.roomId !== targetRoomId) return;

        let nextNode = null;
        let nearProb = 0.0;

        if (!isVictimBlocked && effective.engine === 'rl' && model) {
            // 強化学習済み GRU-PPO モデルによる不完全情報推論 (被害者の現在位置は参照しない)
            const session = this.syncNeuralSession(data, room, model, graph, victimPlayer, aiPlayer, currentTurn);
            nearProb = this.estimateNearbyProb(graph, session.cPos, session.belief);

            const obs = graph.buildObs(
                session.cPos,
                session.vStart,
                session.visited,
                session.prevAct,
                session.belief,
                session.turnIdx
            );
            const mask = graph.validMask[session.cPos];
            const { logits, hNext } = model.forward(obs, session.hidden, mask);

            const tempArg = effective.deterministic ? 0.0 : effective.temperature;
            const act = model.sampleAction(logits, mask, tempArg, effective.blunderProb);
            const toIdx = graph.nextNode[session.cPos][act];

            if (toIdx >= 0) {
                const candidateId = graph.idxToNodeId(toIdx);
                if (validMoves.includes(candidateId)) {
                    nextNode = candidateId;
                    session.hidden = hNext;
                    session.pendingStep = {
                        turn: currentTurn,
                        fromIdx: session.cPos,
                        toIdx,
                        act,
                    };
                }
            }
        }

        if (!nextNode) {
            if (!isVictimBlocked) {
                // 従来ロジック選択時、または重みファイル読み込み失敗時のフォールバック
                if (effective.blunderProb > 0 && Math.random() < effective.blunderProb) {
                    nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
                } else {
                    const shortestPath = window.mapManager.getShortestPath(aiPlayer.current_node, victimPlayer.current_node);
                    if (shortestPath && shortestPath.length > 1) {
                        nextNode = shortestPath[1];
                    } else {
                        nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
                    }
                }
                const dist = window.mapManager.getDistance(aiPlayer.current_node, victimPlayer.current_node);
                nearProb = dist <= 2 ? 1.0 : 0.0;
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
            const isNight = room.map_theme === 'night_town' || room.map_theme === 'night';
            const deceptivePool = isNight
                ? (isKids ? this.kidsNightDeceptiveChats : this.nightDeceptiveChats)
                : (isKids ? this.kidsResidentialDeceptiveChats : this.residentialDeceptiveChats);
            // 被害者の実座標ではなく、AI自身の信念分布 (設定しきい値以上) で接近チャットへ切替
            const pool = nearProb >= effective.chatNearThreshold
                ? (isKids ? this.kidsChasingChats : this.chasingChats)
                : deceptivePool;
            chatText = pool[Math.floor(Math.random() * pool.length)];
        }

        await window.apiService.submitTurnAction(targetRoomId, aiPlayer.id, nextNode, chatText);

        if (this.active && window.gameManager) {
            window.gameManager.syncGameState();
        }
    }

    async onPlayerChat() {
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

            const isKids = window.languageManager && window.languageManager.isKidsMode;
            const defaultReplies = [
                'どこにいるの？写真送ってよ',
                'そっちに向かってるよ！',
                '近くにいる気がするんだけどな',
                '急にどうしたの？',
                '大丈夫？すぐ助けに行くからね',
                '待ってて、すぐ合流できるよ'
            ];
            const kidsReplies = [
                'どこに いるの？しゃしん おくってよ',
                'そっちに むかってるよ！',
                'ちかくに いる きがするんだけどな',
                'きゅうに どうしたの？',
                'だいじょうぶ？すぐ たすけに いくからね',
                'まってて、すぐ あえるよ'
            ];

            const pool = isKids ? kidsReplies : defaultReplies;
            const reply = pool[Math.floor(Math.random() * pool.length)];
            try {
                await window.apiService.sendChat(targetRoomId, aiPlayer.id, reply);
                if (this.active && window.gameManager) {
                    window.gameManager.syncGameState();
                }
            } catch (e) {
                // ブロック直後や終了直後の競合は無視
            }
        }, 1200);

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
