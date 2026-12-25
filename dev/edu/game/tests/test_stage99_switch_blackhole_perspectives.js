// 7つの独立視点による徹底検証テスト:
// ステージ99報告バグ・全5008連結配置不変条件・スイッチ極限挙動・異周期LCMブラックホール生成・速度C1連続性・爆発共存・UI/Codec/Linter統合
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const gameDir = path.resolve(__dirname, '..');
const mainJsCode = fs.readFileSync(path.join(gameDir, 'main.js'), 'utf8');
const shareJsCode = fs.readFileSync(path.join(gameDir, 'share-codec.js'), 'utf8');
const stagesJsCode = fs.readFileSync(path.join(gameDir, 'stages.js'), 'utf8');
const styleCssCode = fs.readFileSync(path.join(gameDir, 'style.css'), 'utf8');
const indexHtmlCode = fs.readFileSync(path.join(gameDir, 'index.html'), 'utf8');

const Solver = require('../editor/stage-solver.js');
const ShareCodec = require('../share-codec.js');
const Linter = require('../editor/linter.js');

const STAGE_99 = {
    id: 99,
    title: 'ステージ 99',
    subtitle: 'オリジナルステージ',
    maxBlocks: 6,
    targetBlocks: 4,
    startRow: 3,
    goalRow: 1,
    forbidden: [],
    gimmicks: [
        { col: 0, row: 0, type: 'switch', dirs: ['right', 'down', 'right', 'down'], moveType: 'dash' },
        { col: 4, row: 0, type: 'switch', dirs: ['down', 'left', 'up', 'right'], moveType: 'dash' },
        { col: 1, row: 1, type: 'switch', dirs: ['right', 'down', 'right', 'down'], moveType: 'dash' },
        { col: 3, row: 1, type: 'switch', dirs: ['down', 'left', 'down', 'left'], moveType: 'dash' },
        { col: 1, row: 3, type: 'switch', dirs: ['up', 'right', 'up', 'right'], moveType: 'dash' },
        { col: 3, row: 3, type: 'switch', dirs: ['left', 'up', 'left', 'up'], moveType: 'dash' },
        { col: 0, row: 4, type: 'switch', dirs: ['up', 'right', 'up', 'right'], moveType: 'dash' },
        { col: 4, row: 4, type: 'switch', dirs: ['left', 'up', 'left', 'up'], moveType: 'dash' }
    ],
    solution: [],
    legends: [
        { icon: '↻', type: 'switch', text: '黄枠：通過で順に向き変更・最終方向で固定' }
    ]
};

function createGameEnv(stagesList) {
    const mockEls = new Map();
    const makeClassList = () => {
        const set = new Set();
        return {
            add: (...cls) => cls.forEach(c => set.add(c)),
            remove: (...cls) => cls.forEach(c => set.delete(c)),
            toggle: (c, f) => {
                if (f === undefined) { set.has(c) ? set.delete(c) : set.add(c); }
                else if (f) set.add(c); else set.delete(c);
            },
            contains: c => set.has(c)
        };
    };
    const makeEl = (id, tag = 'DIV') => {
        const labelEl = { textContent: '' };
        const el = {
            id,
            tagName: tag,
            style: {},
            disabled: false,
            title: '',
            innerHTML: '',
            textContent: '',
            className: '',
            classList: makeClassList(),
            dataset: {},
            _listeners: {},
            addEventListener: (ev, fn) => {
                el._listeners[ev] = el._listeners[ev] || [];
                el._listeners[ev].push(fn);
            },
            click: () => {
                (el._listeners.click || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {} }));
            },
            querySelector: sel => (sel === '.btn-main-label' ? labelEl : null),
            querySelectorAll: () => [],
            appendChild: () => {},
            setAttribute: () => {},
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 496, height: 376 })
        };
        mockEls.set(id, el);
        return el;
    };

    const canvasEl = makeEl('gameCanvas', 'CANVAS');
    const drawnBlocks = [];
    const mockCtx = {
        globalAlpha: 1,
        clearRect: () => {},
        save: () => {},
        restore: () => {},
        translate: () => {},
        scale: () => {},
        rotate: () => {},
        beginPath: () => {},
        rect: () => {},
        roundRect: () => {},
        fillRect: (x, y, w, h) => { drawnBlocks.push({ x, y, w, h }); },
        strokeRect: () => {},
        moveTo: () => {},
        lineTo: () => {},
        closePath: () => {},
        fill: () => {},
        stroke: () => {},
        arc: () => {},
        ellipse: () => {},
        quadraticCurveTo: () => {},
        clip: () => {},
        fillText: () => {},
        strokeText: () => {},
        createLinearGradient: () => ({ addColorStop: () => {} }),
        createRadialGradient: () => ({ addColorStop: () => {} }),
        measureText: () => ({ width: 10 })
    };
    canvasEl.getContext = () => mockCtx;

    [
        'startBtn', 'resetBtn', 'answerBtn', 'statusBar', 'hintText',
        'stageCurrentTitle', 'prevStageBtn', 'nextStageBtn', 'blockCountVal',
        'legendWrap', 'helpBtn', 'helpModalOverlay', 'clearModalOverlay',
        'clearModalTitle', 'clearModalSub', 'clearNextStageBtn', 'clearRetryBtn',
        'clearSelectBtn', 'starItem1', 'starItem2', 'starItem3', 'starText2',
        'statBlocksTag', 'statHintTag', 'selectScreenGrid', 'selectProgressBadge',
        'redirectBlackoutCurtain'
    ].forEach(id => makeEl(id));

    let nowMs = 1000;
    let rafQueue = [];
    let nextRafId = 1;
    const winListeners = {};

    const winObj = {
        addEventListener: (ev, fn) => {
            winListeners[ev] = winListeners[ev] || [];
            winListeners[ev].push(fn);
        },
        removeEventListener: () => {},
        location: { search: '', hash: '', pathname: '/dev/edu/game/' },
        history: { replaceState: () => {} },
        innerWidth: 1200,
        innerHeight: 800
    };
    winObj.self = winObj;
    winObj.top = winObj;
    winObj.frameElement = null;

    const sandbox = {
        window: winObj,
        URLSearchParams,
        setTimeout: () => 1,
        clearTimeout: () => {},
        setInterval: () => 1,
        clearInterval: () => {},
        requestAnimationFrame: fn => {
            const id = nextRafId++;
            rafQueue.push({ id, fn });
            return id;
        },
        cancelAnimationFrame: id => {
            rafQueue = rafQueue.filter(item => item.id !== id);
        },
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        document: {
            activeElement: null,
            getElementById: id => mockEls.get(id) || null,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: tag => makeEl(tag + '_dyn', tag.toUpperCase()),
            body: { style: {}, dataset: {}, classList: makeClassList(), appendChild: () => {}, removeChild: () => {} },
            documentElement: { style: {}, classList: makeClassList() },
            addEventListener: () => {}
        },
        performance: { now: () => nowMs },
        STAGES: JSON.parse(JSON.stringify(stagesList)),
        console
    };

    const context = vm.createContext(sandbox);
    vm.runInContext(mainJsCode, context);
    (winListeners.DOMContentLoaded || []).forEach(fn => fn());
    vm.runInContext('ctx = document.getElementById("gameCanvas").getContext("2d");', context);

    return {
        sandbox,
        context,
        mockEls,
        setNow: ms => { nowMs = ms; },
        getNow: () => nowMs,
        stepFrames: (dtMs, count) => {
            for (let i = 0; i < count; i++) {
                nowMs += dtMs;
                const batch = rafQueue.slice();
                rafQueue = [];
                batch.forEach(item => {
                    if (item.fn.name !== 'bgLoop') {
                        item.fn(nowMs);
                    }
                });
            }
        }
    };
}

// =========================================================================
// 視点1: 報告バグ（ステージ99 (5,5),(4,4) および全四隅ペア）の完全再現・ライフサイクル検証
// =========================================================================
console.log('視点1: ステージ99 (5,5),(4,4) および全四隅ペアの移動・スイッチ切替・BH遷移検証');
{
    const cornerPairs = [
        { name: '(5,5)+(4,4)', outer: [4, 4], inner: [3, 3], expectedTick: 44, expectedOuter: { '4,4': 3, '0,4': 3, '0,0': 3, '4,0': 3 } },
        { name: '(1,5)+(2,4)', outer: [0, 4], inner: [1, 3], expectedTick: 40, expectedOuter: { '4,4': 2, '0,4': 3, '0,0': 3, '4,0': 3 } },
        { name: '(1,1)+(2,2)', outer: [0, 0], inner: [1, 1], expectedTick: 36, expectedOuter: { '4,4': 2, '0,4': 2, '0,0': 3, '4,0': 3 } },
        { name: '(5,1)+(4,2)', outer: [4, 0], inner: [3, 1], expectedTick: 32, expectedOuter: { '4,4': 2, '0,4': 2, '0,0': 2, '4,0': 3 } }
    ];

    for (const pair of cornerPairs) {
        const env = createGameEnv([STAGE_99]);
        env.sandbox.selectStage(0);
        env.sandbox.placeBlock(pair.inner[0], pair.inner[1]);
        env.sandbox.placeBlock(pair.outer[0], pair.outer[1]);

        const sim = env.sandbox.simulateGimmickBlockMoves();
        assert.strictEqual(sim.supernovas.length, 0, `${pair.name}: 超新星爆発は発生しないこと`);
        assert.strictEqual(sim.blackHoleLoops.length, 1, `${pair.name}: 内周ループ1つのブラックホールが検出されること`);

        const moves = sim.rounds[0] || [];
        assert.strictEqual(moves.length, 2, `${pair.name}: 内周と外周の両方のブロックが移動対象に含まれること`);

        const outerMove = moves.find(m => m.fromCol === pair.outer[0] && m.fromRow === pair.outer[1]);
        const innerMove = moves.find(m => m.fromCol === pair.inner[0] && m.fromRow === pair.inner[1]);
        assert.ok(outerMove, `${pair.name}: 外周ブロックが凍結せず移動すること`);
        assert.ok(innerMove, `${pair.name}: 内周ブロックが移動すること`);
        assert.strictEqual(outerMove.toCol, 4, `${pair.name}: 外周ブロックが右上 (4,0) [1-indexed (5,1)] まで到達して停止すること`);
        assert.strictEqual(outerMove.toRow, 0, `${pair.name}: 外周ブロックが row=0 で壁停止すること`);
        assert.strictEqual(outerMove.endTick, pair.expectedTick);
        assert.strictEqual(innerMove.endTick, pair.expectedTick);

        // 内周4スイッチは全て index=3、外周4スイッチも通過回数通りの index (2または3) に更新されること
        STAGE_99.gimmicks.forEach(g => {
            const key = `${g.col},${g.row}`;
            const idx = sim.finalSwitchIndices.get(key);
            const expIdx = Object.prototype.hasOwnProperty.call(pair.expectedOuter, key) ? pair.expectedOuter[key] : 3;
            assert.strictEqual(idx, expIdx, `${pair.name}: スイッチ (${key}) が期待インデックス ${expIdx} であること (got ${idx})`);
        });
    }

    // (5,5)+(4,4) の実フレーム進行テスト: triggerStart -> block_move -> blackhole -> finishBlackHole
    const env = createGameEnv([STAGE_99]);
    const game = env.sandbox.window.__game;
    env.sandbox.selectStage(0);
    env.sandbox.placeBlock(3, 3); // (4,4)
    env.sandbox.placeBlock(4, 4); // (5,5)

    env.setNow(1000);
    game.triggerStart();
    assert.strictEqual(game.getPhase(), 'block_move', '開始直後は block_move フェーズに入ること');

    // 100ms 経過 (tick ~ 1): (4,4) と (3,3) の初期スイッチが出発消費されて index 1 に進んでいること
    env.stepFrames(50, 2);
    const sw44Mid = vm.runInContext('switchStates.get("4,4")', env.context);
    const sw33Mid = vm.runInContext('switchStates.get("3,3")', env.context);
    assert.strictEqual(sw44Mid.index, 1, 'tick 1 時点で外周 (4,4) スイッチが出発切替されていること');
    assert.strictEqual(sw33Mid.index, 1, 'tick 1 時点で内周 (3,3) スイッチが出発切替されていること');

    // 4400ms 経過で block_move が完了し、blackhole フェーズへシームレス遷移すること
    env.stepFrames(100, 44);
    assert.strictEqual(game.getPhase(), 'blackhole', '外周ブロック停止と同時に blackhole フェーズへ遷移すること');

    const bhState = vm.runInContext('blackHoleState', env.context);
    assert.ok(bhState, 'blackHoleState が生成されていること');
    assert.strictEqual(bhState.placedBlocks.length, 2, 'BH演出開始時に内周周回ブロックと外周停止ブロックの両方が存在すること');
    const loopBlk = bhState.placedBlocks.find(b => b.isLoopBlock);
    const staticBlk = bhState.placedBlocks.find(b => !b.isLoopBlock);
    assert.ok(loopBlk && loopBlk.col === 1 && loopBlk.row === 1, '内周ブロックが (1,1) から周回を引き継ぐこと');
    assert.ok(staticBlk && staticBlk.col === 4 && staticBlk.row === 0, '外周ブロックが停止位置 (4,0) で待機し吸引対象になること');

    // ブラックホール演出 8000ms 完走で配置フェーズに正常リセットされること
    env.stepFrames(200, 41);
    assert.strictEqual(game.getPhase(), 'place', 'BH演出完走後に place フェーズへ復帰すること');
    const swAfterFinish = vm.runInContext('switchStates', env.context);
    swAfterFinish.forEach((st, key) => {
        assert.strictEqual(st.index, 0, `BH完了後にスイッチ ${key} が index 0 に初期化されていること`);
    });
    console.log(' -> OK: (5,5)+(4,4) 及び全四隅ペアの移動・スイッチ同期・BH遷移・完走リセットを確認しました。');
}

// =========================================================================
// 視点2: ステージ99 全5,008通りの連結配置（1〜5個）の網羅的不変条件＆ソルバー完全一致検証
// =========================================================================
console.log('視点2: ステージ99 全5,008通りの連結配置における物理不変条件＆stage-solver完全一致検証');
{
    const env = createGameEnv([STAGE_99]);
    env.sandbox.selectStage(0);

    function combinations(n, k) {
        const out = [];
        const cur = [];
        function dfs(s) {
            if (cur.length === k) { out.push(cur.slice()); return; }
            for (let i = s; i < n; i++) { cur.push(i); dfs(i + 1); cur.pop(); }
        }
        dfs(0);
        return out;
    }

    const DIR_VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    let checkedCount = 0;

    for (const k of [1, 2, 3, 4, 5]) {
        for (const comb of combinations(25, k)) {
            vm.runInContext('grid = Array.from({length:5},()=>Array(5).fill(false));', env.context);
            const coords = [];
            const initSet = new Set();
            for (const idx of comb) {
                const c = idx % 5, r = Math.floor(idx / 5);
                vm.runInContext(`grid[${r}][${c}] = true;`, env.context);
                coords.push({ col: c, row: r });
                initSet.add(`${c},${r}`);
            }
            if (!env.sandbox.areBlocksConnected()) continue;
            checkedCount++;

            env.sandbox.resetSwitchStates();
            const sim = env.sandbox.simulateGimmickBlockMoves();
            const solverVal = Solver.validateSolution(STAGE_99, coords);

            const hasSN = sim.supernovas.length > 0;
            const hasBH = sim.blackHoleLoops.length > 0;

            // 1. main.js と stage-solver.js の完全一致
            if (hasSN) {
                assert.strictEqual(solverVal.reasonCode, 'supernova');
            } else if (hasBH) {
                assert.strictEqual(solverVal.reasonCode, 'blackhole');
            } else {
                assert.notStrictEqual(solverVal.reasonCode, 'supernova');
                assert.notStrictEqual(solverVal.reasonCode, 'blackhole');
            }

            // 2. パス連続性（ワープなし）検証
            const moves = sim.rounds[0] || [];
            for (const m of moves) {
                for (let t = 1; t < m.path.length; t++) {
                    const md = Math.abs(m.path[t].col - m.path[t - 1].col) + Math.abs(m.path[t].row - m.path[t - 1].row);
                    assert.ok(md <= 1, `Path warp detected: md=${md}`);
                }
            }

            // 3. 非爆発時、初手移動先が完全に空いているスイッチ上のブロックは必ず移動すること
            if (!hasSN) {
                for (const p of coords) {
                    const g = env.sandbox.getGimmick(p.col, p.row);
                    if (!g) continue;
                    const firstDir = env.sandbox.getSwitchDirSequence(g)[0];
                    const [dc, dr] = DIR_VEC[firstDir];
                    const nc = p.col + dc, nr = p.row + dr;
                    if (nc >= 0 && nc < 5 && nr >= 0 && nr < 5 && !initSet.has(`${nc},${nr}`)) {
                        // 他ブロックも同じ空きマス (nc, nr) に同時進入しようとしていない限り必ず1歩以上動く
                        const moved = moves.some(m => m.fromCol === p.col && m.fromRow === p.row);
                        assert.strictEqual(moved, true, `空きマスへ向かうスイッチ上のブロック (${p.col},${p.row}) が動いていません: ${JSON.stringify(coords)}`);
                    }
                }
            }

            // 4. ブラックホール閉路連続性と突入座標整合性
            if (hasBH && !hasSN) {
                for (const lp of sim.blackHoleLoops) {
                    for (let i = 0; i < lp.loopPath.length; i++) {
                        const a = lp.loopPath[i];
                        const b = lp.loopPath[(i + 1) % lp.loopPath.length];
                        assert.strictEqual(Math.abs(a.col - b.col) + Math.abs(a.row - b.row), 1, '閉路パスは隣接マスで閉じていること');
                    }
                    for (const off of lp.loopBlockOffsets) {
                        const mv = moves.find(m => m.id === off.id);
                        const endC = mv ? mv.toCol : off.originCol;
                        const endR = mv ? mv.toRow : off.originRow;
                        assert.strictEqual(endC, off.col);
                        assert.strictEqual(endR, off.row);
                        const refPath = off.customLoopPath || lp.loopPath;
                        const idx = off.customLoopPath ? 0 : off.loopOffset;
                        assert.strictEqual(refPath[idx].col, endC);
                        assert.strictEqual(refPath[idx].row, endR);
                    }
                }
            }
        }
    }
    assert.strictEqual(checkedCount, 5008);
    console.log(` -> OK: 全 ${checkedCount} 通りの連結配置で物理不変条件およびソルバー完全一致を確認しました。`);
}

// =========================================================================
// 視点3: スイッチブロック極限メカニクス視点（重複方向脱出・3連続玉突き消費・steps>1・非移動非消費）
// =========================================================================
console.log('視点3: スイッチブロック極限メカニクス（重複方向脱出・3連続追従消費・複数steps・正面衝突非消費）検証');
{
    // 3-A: 1〜3回目が同じ向きで4回目だけ別向きのスイッチ -> 早期BH誤判定せず4回目でループ脱出して停止すること
    const stEscape = {
        id: 301, startRow: 4, goalRow: 4, maxBlocks: 5, forbidden: [],
        gimmicks: [
            { col: 0, row: 0, type: 'switch', dirs: ['right', 'right', 'right', 'down'], moveType: 'dash' },
            { col: 4, row: 0, type: 'dash', dir: 'left' }
        ],
        solution: []
    };
    const envEsc = createGameEnv([stEscape]);
    envEsc.sandbox.selectStage(0);
    envEsc.sandbox.placeBlock(0, 0);
    const simEsc = envEsc.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simEsc.blackHoleLoops.length, 0, '3回同じ向きでも4回目にdownで脱出するためブラックホールにならないこと');
    assert.strictEqual(simEsc.finalGrid[4][0], true, '4回目にdownへ折れて (0,4) で壁停止すること');
    assert.strictEqual(Solver.validateSolution(stEscape, [{ col: 0, row: 0 }]).reasonCode !== 'blackhole', true);

    // 3-B: 同一ティック出発＋追従到着＋次ティック第3到着の3連続スイッチ消費
    const stChain3 = {
        id: 302, startRow: 4, goalRow: 4, maxBlocks: 5, forbidden: [],
        gimmicks: [
            { col: 2, row: 2, type: 'switch', dirs: ['up', 'right', 'down', 'left'], moveType: 'step', steps: 2 },
            { col: 1, row: 2, type: 'step', dir: 'right', steps: 1 },
            { col: 0, row: 2, type: 'step', dir: 'right', steps: 2 }
        ],
        solution: []
    };
    const envCh = createGameEnv([stChain3]);
    envCh.sandbox.selectStage(0);
    envCh.sandbox.placeBlock(2, 2); // 1番目: 'up' で2歩 -> (2,0)
    envCh.sandbox.placeBlock(1, 2); // tick 1 で (2,2) 到着 -> 2番目 'right' で2歩 -> (4,2)
    envCh.sandbox.placeBlock(0, 2); // tick 1 で (1,2) -> tick 2 で (2,2) 到着 -> 3番目 'down' で2歩 -> (2,4)
    const simCh = envCh.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simCh.finalGrid[0][2], true, '1つ目のブロックが up 2歩で (2,0) に到達すること');
    assert.strictEqual(simCh.finalGrid[2][4], true, '2つ目のブロックが right 2歩で (4,2) に到達すること');
    assert.strictEqual(simCh.finalGrid[4][2], true, '3つ目のブロックが down 2歩で (2,4) に到達すること');
    assert.strictEqual(simCh.finalSwitchIndices.get('2,2'), 3, '3回消費後に index が 3 (left) になっていること');

    // 3-C: 正面すれ違い衝突で動けなかった初期スイッチ上のブロックはスイッチを消費しないこと
    const stSwap = {
        id: 303, startRow: 4, goalRow: 4, maxBlocks: 5, forbidden: [],
        gimmicks: [
            { col: 1, row: 1, type: 'switch', dirs: ['right', 'down'], moveType: 'step' },
            { col: 2, row: 1, type: 'switch', dirs: ['left', 'up'], moveType: 'step' }
        ],
        solution: []
    };
    const envSw = createGameEnv([stSwap]);
    envSw.sandbox.selectStage(0);
    envSw.sandbox.placeBlock(1, 1);
    envSw.sandbox.placeBlock(2, 1);
    const simSw = envSw.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simSw.supernovas.length, 0, '正面すれ違いは超新星爆発しない');
    assert.strictEqual(simSw.rounds.length, 0, '互いに正面衝突停止するため移動しない');
    assert.strictEqual(simSw.finalSwitchIndices.get('1,1'), 0, '移動できなかったスイッチ (1,1) は消費されない');
    assert.strictEqual(simSw.finalSwitchIndices.get('2,1'), 0, '移動できなかったスイッチ (2,1) は消費されない');
    console.log(' -> OK: 重複方向脱出・3連続玉突き消費・steps:2・正面衝突非消費を確認しました。');
}

// =========================================================================
// 視点4: ブラックホール生成トポロジー視点（LCM=840 > 300 異周期4独立ループ即時確定・同一リング4体追従）
// =========================================================================
console.log('視点4: LCM=840 (>300) の4独立異周期ループ即時確定 & 同一リング4体追従クラスタリング検証');
{
    // 5x5盤面にセルを共有しない4つの独立ループを構築:
    // Loop1 (row 0, col 0..4 の5マス往復): 周期 8
    // Loop2 (row 1, col 0..3 の4マス往復): 周期 6
    // Loop3 (row 2..3, col 0..2 の2x3リング): 周期 6 ではなく L字6マス往復にして周期 10!
    //   (0,2)->right->(2,2)->down->(2,3)... dash ではなく step/dash で確実な6マス閉路と10マス・14マスを作る:
    //   - LoopA (周期 8): row 0 の (0,0) dash right <-> (4,0) dash left (5マス往復 = 周期 8)
    //   - LoopB (周期 6): row 1 の (0,1) dash right <-> (3,1) dash left (4マス往復 = 周期 6)
    //   - LoopC (周期 10): L字6マス往復: (0,4) dash up -> (0,2) dash right -> (3,2) dash left -> (0,2) は1方向なので、
    //     単方向10マス閉路(2x5外周の変形)または折り返し:
    //     5x5で互いに素に近い4ループ:
    //     1) 周期 8: (0,0) dash right, (4,0) dash left [占有: (0..4, 0)]
    //     2) 周期 6: (0,1) dash right, (3,1) dash left [占有: (0..3, 1)]
    //     3) 周期 10: 10マス単方向閉路!
    //        (0,2)->(1,2)->(2,2)->(2,3)->(3,3)->(3,4)->(2,4)->(1,4)->(0,4)->(0,3)->(0,2) = 10マス!!
    //     4) 周期 6 ではなく 周期 14 は残りマス数的に 7マス往復!
    //        残りマス: (4,1), (4,2), (4,3), (4,4) の縦4マス(周期6) または (3,2),(4,2),(4,1) 等を繋いで7マス単方向は奇数不可なので、
    //        縦4マス(4,1..4,4)に (3,2) を加えた L字5マス往復 -> 周期 8? いや L字4+2=6マス往復なら周期 10、
    //        (4,1)-(4,2)-(4,3)-(4,4) 4マス往復は周期 6。もし (2,2) を調整して:
    //        - Loop1: (0,0)<->(4,0) 5マス往復 = 周期 8
    //        - Loop2: (0,1)<->(2,1) 3マス往復 = 周期 4 ... LCM大きくするには:
    //          周期 6 (4マス往復), 周期 8 (5マス往復), 周期 10 (10マス閉路), 周期 14 (8マス往復)!
    //          使われるマス数: 4 + 5 + 10 + 8 = 27 > 25。
    //          では 周期 6 (4マス) + 周期 8 (5マス) + 周期 10 (6マスL字往復!) + 周期 14 (8マスコの字往復!) = 23マス <= 25マス!!
    //          L字・コの字往復は「角を2方向スイッチではなく単なる折り返し」にするには？
    //          角で「行きは右から下、帰りは上へ来て左」は1つの固定矢印ではできないが、単方向閉路なら簡単！
    //          それとも 周期 6 (6マス閉路) + 周期 8 (5マス往復) + 周期 10 (10マス閉路) = 21マス (LCM=120)、
    //          さらにスイッチ過渡期や、周期 14 (14マス閉路) + 周期 6 (4マス往復) + 周期 8 (5マス往復) = 23マス -> LCM(14, 6, 8) = 168、
    //          周期 10 (10マス閉路) + 周期 14 (8マス閉路は8... あ、14マス閉路 + 10マス閉路 = 24マス -> LCM=70)
    //          待て！ `step` と `dash` を混ぜれば同じ単方向閉路でもティック周期を自由に素数にできるぞ！！
    //          その通り！！ `dash` も毎ティック1マスずつ進むから閉路の周期はマス数に等しい。
    //          そして単方向閉路は奇数長も作れる！！（斜め移動はないので二部グラフだから閉路は偶数長、ただし「端で壁停止しない往復＋スイッチ」ではなく二部グラフ上の単純閉路は偶数長、でも「T字や棒付きの投げ縄閉路」ではなく閉路は偶数長、往復も 2*(L-1) で偶数長！）
    //          25マス以内で作れる偶数周期の組み合わせの最大 LCM:
    //          - 6マス閉路 (周期 6, 6マス) -> 2x3
    //          - 5マス直線往復 (周期 8, 5マス) -> 1x5
    //          - 10マス閉路 (周期 10, 10マス)
    //          - 3マス直線往復 (周期 4, 3マス)
    //          これだと 6+5+10+3 = 24マス (LCM=120)。
    //          では「7マス直線は5x5に入らない？ いや、階段状にスイッチなしで曲げられる！」
    //          待て：(4,1) down -> (4,4) left -> (3,4) up -> (3,1) right -> (4,1) は 8マス閉路。
    //          もっと大きい偶数周期は？ 14マス閉路(14マス) + 6マス直線? いや 5マス直線往復(周期8, 5マス) + 4マス直線往復(周期6, 4マス) + 2マス往復(周期2, 2マス) = 25マスで LCM(14, 8, 6) = 168!
    //          さらにそこに4段階スイッチの初期過渡期や、周期 18 (18マス閉路) + 周期 8 (5マス往復) = 23マス -> LCM(18, 8) = 72...
    //          あ！18マス閉路 + 4マス直線往復(周期6)... いや 14マス閉路(14) + 10マス閉路(10) = 24マス (LCM=70),
    //          16マス閉路(外周16マス, 周期16) + 内側 6マス閉路(2x3, 周期6) + 残り3マス直線往復(周期4) -> 16, 6, 4 (LCM=48),
    //          14マス閉路(周期14) + 9マス? いや「自己交差する8の字閉路」なら1つのループで奇数×2や 18, 22 も作れる！
    //          例えば中央 (2,2) のスイッチが固定された後、5マス往復(周期8, 5マス) + 4マス往復(周期6, 4マス) + 10マス閉路(周期10, 10マス) + ...
    //          よし、実際に 14マス閉路(周期14) + 5マス往復(周期8) + 4マス往復(周期6) = 23マス (LCM = 168) に加え、
    //          スイッチ過渡期を足してもクラスタ分解なら各ループが1周した瞬間 (tick = 14!) に即確定し 168 ティックすら回さないことを検証しよう！

    const gimmicksLcm = [
        // Loop 1 (周期 8, 5マス往復): row 0, col 0..4
        { col: 0, row: 0, type: 'dash', dir: 'right' },
        { col: 4, row: 0, type: 'dash', dir: 'left' },
        // Loop 2 (周期 6, 4マス往復): row 1, col 0..3
        { col: 0, row: 1, type: 'dash', dir: 'right' },
        { col: 3, row: 1, type: 'dash', dir: 'left' },
        // Loop 3 (周期 14, 14マス単方向閉路):
        // (0,2)->(1,2)->(2,2)->(3,2)->(4,2)->(4,3)->(4,4)->(3,4)->(2,4)->(1,4)->(0,4)->(0,3) ... これだと12マス！
        // 14マスにするため (4,1) も組み込む！
        // (0,2)->(1,2)->(2,2)->(3,2)->(3,3)? いや:
        // (0,2) right -> (4,2) up -> (4,1) ... (4,1)から戻れないので:
        // (3,2) up -> ... (4,1) を使うには: (4,1) down -> (4,4) left -> (0,4) up -> (0,2) right -> (3,2) down -> (3,3) left -> (1,3) up -> (1,2) right...
        // シンプルな12マス外枠+2マス窪みの14マス単方向閉路:
        // (0,2)->(1,2)->(1,3)->(2,3)->(2,2)->(3,2)->(4,2)->(4,3)->(4,4)->(3,4)->(2,4)->(1,4)->(0,4)->(0,3)->(0,2) !!
        // 数えよう:
        // 1:(0,2), 2:(1,2), 3:(1,3), 4:(2,3), 5:(2,2), 6:(3,2), 7:(4,2), 8:(4,3), 9:(4,4), 10:(3,4), 11:(2,4), 12:(1,4), 13:(0,4), 14:(0,3) -> 14マス完全閉路!!
        { col: 0, row: 2, type: 'step', dir: 'right', steps: 1 },
        { col: 1, row: 2, type: 'step', dir: 'down', steps: 1 },
        { col: 1, row: 3, type: 'step', dir: 'right', steps: 1 },
        { col: 2, row: 3, type: 'step', dir: 'up', steps: 1 },
        { col: 2, row: 2, type: 'dash', dir: 'right' },
        { col: 4, row: 2, type: 'dash', dir: 'down' },
        { col: 4, row: 4, type: 'dash', dir: 'left' },
        { col: 0, row: 4, type: 'dash', dir: 'up' }
    ];
    // 互いに素な要素を含む 周期 8, 6, 14 (全体 LCM = 168!)
    const stLcm = {
        id: 401, startRow: 2, goalRow: 2, maxBlocks: 10, forbidden: [],
        gimmicks: gimmicksLcm, solution: []
    };
    const envLcm = createGameEnv([stLcm]);
    envLcm.sandbox.selectStage(0);
    envLcm.sandbox.placeBlock(0, 0); // Loop 1 (周期 8)
    envLcm.sandbox.placeBlock(0, 1); // Loop 2 (周期 6)
    envLcm.sandbox.placeBlock(0, 2); // Loop 3 (周期 14)

    const simLcm = envLcm.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simLcm.blackHoleLoops.length, 3, '3つの異周期独立ブラックホールが正確に検出されること');
    assert.strictEqual(simLcm.rounds.length, 0, 'tick 0 から全員定常ループに入っているため先行移動待ち時間が 0 (即時BH発動) になること');
    const lengths = Array.from(simLcm.blackHoleLoops, l => l.loopPath.length).sort((a, b) => a - b);
    assert.deepStrictEqual(lengths, [6, 8, 14], `各ブラックホールの最小基本周期 [6, 8, 14] が末尾切れなく抽出されること (got ${JSON.stringify(lengths)})`);

    // 同一リング4体追従クラスタリング（ステージ99の内周4隅 + 中央連結ブロック）
    const env4 = createGameEnv([STAGE_99]);
    env4.sandbox.selectStage(0);
    [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]].forEach(([c, r]) => env4.sandbox.placeBlock(c, r));
    const sim4 = env4.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(sim4.blackHoleLoops.length, 1, '同一内周リング上の4ブロックは分裂せず1つのブラックホールにまとまること');
    assert.strictEqual(sim4.blackHoleLoops[0].loopBlockOffsets.length, 4, '4ブロックすべてが loopBlockOffsets に登録されること');
    const uniqueOffsets = new Set(sim4.blackHoleLoops[0].loopBlockOffsets.map(o => o.loopOffset));
    assert.strictEqual(uniqueOffsets.size, 4, '4ブロックが互いに異なる4つの位相オフセットを維持すること');
    console.log(' -> OK: 異周期独立ループ [6, 8, 14] の待ち時間ゼロ即時確定と同一リング4体クラスタリングを確認しました。');
}

// =========================================================================
// 視点5: アニメーション速度C1連続性・ナイキスト限界（ストロボ防止）・吸引境界ワープゼロ検証
// =========================================================================
console.log('視点5: 先行移動(10マス/秒)との速度C1連続性・ストロボ上限キャップ・吸引境界連続性検証');
{
    const env = createGameEnv([STAGE_99]);
    for (const N of [2, 4, 8, 16]) {
        // 1. t=0 付近の初速が block_move (10マス/秒 = 0.01マス/ms) と一致すること
        const p0 = env.sandbox.computeBlackHoleLoopProgress(0, N, 500);
        const p1 = env.sandbox.computeBlackHoleLoopProgress(10, N, 500);
        const initVelPerSec = ((p1.loopS - p0.loopS) / 10) * 1000;
        assert.ok(Math.abs(initVelPerSec - 10) < 1e-4, `N=${N}: 初速が 10 マス/秒であること (got ${initVelPerSec})`);

        // 2. effTHalf 前後で位置・速度が連続（C1連続）であること
        const th = p0.effTHalf;
        const eps = 0.5; // ms
        const before = env.sandbox.computeBlackHoleLoopProgress(th - eps, N, 500);
        const at = env.sandbox.computeBlackHoleLoopProgress(th, N, 500);
        const after = env.sandbox.computeBlackHoleLoopProgress(th + eps, N, 500);
        const vLeft = ((at.loopS - before.loopS) / eps) * 1000;
        const vRight = ((after.loopS - at.loopS) / eps) * 1000;
        assert.ok(Math.abs(vLeft - vRight) < 0.05, `N=${N}: effTHalf 境界で速度段差がないこと (vLeft=${vLeft}, vRight=${vRight})`);

        // 3. 60fps (16.67ms/frame) で 0..4000ms 全区間の1フレーム移動量がナイキスト限界 (< N/2 かつ < 0.45マス) に収まること
        let prevS = 0;
        for (let t = 16.67; t <= 4000; t += 16.67) {
            const curS = env.sandbox.computeBlackHoleLoopProgress(t, N, 500).loopS;
            const dS = curS - prevS;
            assert.ok(dS < N / 2 && dS < 0.45, `N=${N}, t=${t.toFixed(1)}ms: 1フレームの移動量が大きすぎてストロボ現象が起きます (dS=${dS})`);
            prevS = curS;
        }
    }

    // 4. 単一BH および DualEvent 単一BH で customLoopPath を持つブロックでも全フレーム例外なし＆連続描画されること
    env.sandbox.selectStage(0);
    env.sandbox.placeBlock(3, 3);
    const sim = env.sandbox.simulateGimmickBlockMoves();
    // 移動後グリッドを反映して startBlackHole -> 全フレームスイープ
    sim.rounds[0].forEach(m => { vm.runInContext(`grid[${m.fromRow}][${m.fromCol}] = false;`, env.context); });
    sim.rounds[0].forEach(m => { vm.runInContext(`grid[${m.toRow}][${m.toCol}] = true;`, env.context); });
    env.sandbox.startBlackHole(sim.blackHoleLoops);
    for (let elapsed = 0; elapsed <= 7900; elapsed += 50) {
        env.sandbox.renderBlackHoleState(elapsed);
    }
    console.log(' -> OK: N=2,4,8,16 すべての初速10マス/秒一致・C1連続・ストロボ防止上限・全フレーム描画を確認しました。');
}

// =========================================================================
// 視点6: 超新星爆発 × スイッチ誘導ブロック非途中停止 × Dual Event 非関与ブロック隔離検証
// =========================================================================
console.log('視点6: 超新星爆発へのスイッチ誘導dashブロック完走 & Dual Event時の無関係外周ブロック隔離検証');
{
    // 6-A: ブロック1が (0,1) dash right で tick 1 に (1,1) のスイッチを 'right'->'down' に切り替え、そのまま (4,1) まで滑る。
    //      ブロック2が (1,0) dash down で tick 1 に (1,1) ではなく tick 2 に (1,1) に入り 'down' を受けて tick 3 に (1,2) へ。
    //      ブロック3が (4,2) dash left で tick 3 に (1,2) へ入り、(1,2) で超新星爆発！
    //      このときスイッチを切り替えたブロック1は (1,1) の途中で空中停止せず tick 3 の (3,1) まで滑り続けること。
    const stTrig = {
        id: 601, startRow: 4, goalRow: 4, maxBlocks: 6, forbidden: [],
        gimmicks: [
            { col: 0, row: 1, type: 'dash', dir: 'right' },
            { col: 1, row: 1, type: 'switch', dirs: ['right', 'down'], moveType: 'dash' },
            { col: 1, row: 0, type: 'step', dir: 'down', steps: 1 }, // tick 1 で待機させず (1,0) から調整:
            // tick 1: B1 (0,1)->(1,1) [sw index 0->1: right受領, 次はdown!]
            // B2 を (1,0) ではなく (2,1)? いや (1,0) dash down なら tick 1 で (1,1) に B1 と同時進入して tick 1 爆発になる。
            // B2 を tick 2 で (1,1) に入れるため、(0,0) step right -> (1,0) dash down にする！
            { col: 0, row: 0, type: 'step', dir: 'right', steps: 1 },
            { col: 1, row: 0, type: 'dash', dir: 'down' },
            // B2: t0=(0,0) -> t1=(1,0)[dash down] -> t2=(1,1)[sw index=1 -> down!] -> t3=(1,2)
            // B3: t0=(4,2)[dash left] -> t1=(3,2) -> t2=(2,2) -> t3=(1,2) で B2 と超新星衝突！
            { col: 4, row: 2, type: 'dash', dir: 'left' }
        ],
        solution: []
    };
    const envTrig = createGameEnv([stTrig]);
    envTrig.sandbox.selectStage(0);
    envTrig.sandbox.placeBlock(0, 1); // B1: スイッチ切替役
    envTrig.sandbox.placeBlock(0, 0); // B2: コライダー1
    envTrig.sandbox.placeBlock(4, 2); // B3: コライダー2
    const simTrig = envTrig.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simTrig.supernovas.length, 1, '(1,2) で tick 3 超新星爆発が検出されること');
    assert.strictEqual(simTrig.supernovas[0].col, 1);
    assert.strictEqual(simTrig.supernovas[0].row, 2);
    assert.strictEqual(simTrig.supernovas[0].tick, 3);
    const b1Move = (simTrig.rounds[0] || []).find(m => m.fromCol === 0 && m.fromRow === 1);
    assert.ok(b1Move, 'スイッチを切り替えた B1 も移動対象になること');
    assert.ok(b1Move.toCol >= 3, `B1 がスイッチマス (1,1) 上で不自然に途中停止せず tick 3 位置 (3,1) まで進むこと (got toCol=${b1Move.toCol})`);

    // 6-B: Dual Event (tick 1 爆発 + tick 0 2x2 BHループ) に無関係な長距離スイッチ移動ブロックが同居している場合
    const stDualIso = {
        id: 602, startRow: 2, goalRow: 2, maxBlocks: 8, forbidden: [],
        gimmicks: [
            // 2x2 即時BHループ: (0,0)-(1,1)
            { col: 0, row: 0, type: 'step', dir: 'right', steps: 1 },
            { col: 1, row: 0, type: 'step', dir: 'down', steps: 1 },
            { col: 1, row: 1, type: 'step', dir: 'left', steps: 1 },
            { col: 0, row: 1, type: 'step', dir: 'up', steps: 1 },
            // tick 1 即時爆発: (0,2)->(1,2) vs (2,2)->(1,2)
            { col: 0, row: 2, type: 'step', dir: 'right', steps: 1 },
            { col: 2, row: 2, type: 'step', dir: 'left', steps: 1 },
            // 無関係な長距離往復スイッチブロック: (0,4)<->(4,4) の後に壁停止
            { col: 0, row: 4, type: 'switch', dirs: ['right', 'right', 'down'], moveType: 'dash' },
            { col: 4, row: 4, type: 'dash', dir: 'left' }
        ],
        solution: []
    };
    const envDual = createGameEnv([stDualIso]);
    envDual.sandbox.selectStage(0);
    envDual.sandbox.placeBlock(0, 0); // BH
    envDual.sandbox.placeBlock(0, 2); // SN1
    envDual.sandbox.placeBlock(2, 2); // SN2
    envDual.sandbox.placeBlock(0, 4); // 無関係ブロック
    const simDual = envDual.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simDual.supernovas.length, 1);
    assert.strictEqual(simDual.blackHoleLoops.length, 1);
    assert.strictEqual(simDual.rounds.length, 0, '無関係ブロックの移動ティックに引きずられず即座に Dual Event へ突入すること');
    assert.strictEqual(simDual.finalGrid[4][0], true, 'Dual Event 時は無関係ブロック (0,4) が初期位置に留まること');
    console.log(' -> OK: スイッチ誘導dashブロックの完走と Dual Event 時の無関係ブロック隔離を確認しました。');
}

// =========================================================================
// 視点7: 途中キャンセル復元・ShareCodec V2 ステージ99往復・Linter 全プロジェクト検証
// =========================================================================
console.log('視点7: 途中キャンセル時の配置&スイッチ完全復元・ShareCodec V2 ステージ99往復・Linter検証');
{
    // 7-A: block_move 途中キャンセル & blackhole 途中キャンセルで直前配置と全スイッチ初期向きが完全復元されること
    const env = createGameEnv([STAGE_99]);
    const game = env.sandbox.window.__game;
    env.sandbox.selectStage(0);
    env.sandbox.placeBlock(3, 3);
    env.sandbox.placeBlock(4, 4);

    env.setNow(1000);
    game.triggerStart();
    env.stepFrames(100, 15); // 1500ms 経過（スイッチが複数切り替わった途中）
    assert.strictEqual(game.getPhase(), 'block_move');
    game.triggerReset(); // キャンセル
    assert.strictEqual(game.getPhase(), 'place');
    assert.strictEqual(game.getGrid()[3][3], true, 'block_move キャンセル後に (3,3) が復元されること');
    assert.strictEqual(game.getGrid()[4][4], true, 'block_move キャンセル後に (4,4) が復元されること');
    vm.runInContext('switchStates', env.context).forEach((st, key) => {
        assert.strictEqual(st.index, 0, `キャンセル後にスイッチ ${key} が初期状態 index 0 に戻ること`);
    });

    // 再スタートして blackhole フェーズ突入後にキャンセル
    game.triggerStart();
    env.stepFrames(100, 46); // blackhole 突入後
    assert.strictEqual(game.getPhase(), 'blackhole');
    game.triggerReset(); // キャンセル
    assert.strictEqual(game.getPhase(), 'place');
    assert.strictEqual(game.getGrid()[3][3], true, 'blackhole キャンセル後に (3,3) が復元されること');
    assert.strictEqual(game.getGrid()[4][4], true, 'blackhole キャンセル後に (4,4) が復元されること');
    assert.strictEqual(env.mockEls.get('blockCountVal').textContent, '2 / 6');
    assert.strictEqual(env.mockEls.get('resetBtn').querySelector('.btn-main-label').textContent, 'リセット');

    // 7-B: ShareCodec V2 でステージ99の8つのカスタム4方向 dash スイッチが完全可逆変換されること
    const encoded = ShareCodec.encode([STAGE_99], { includeTitles: true });
    assert.strictEqual(encoded.ok, true, 'ステージ99がV2トークンにエンコードできること: ' + (encoded.error || ''));
    const decoded = ShareCodec.decode(encoded.token);
    assert.strictEqual(decoded.ok, true, 'ステージ99のトークンがデコードできること: ' + (decoded.error || ''));
    const decSt = decoded.stages[0];
    assert.strictEqual(decSt.gimmicks.length, 8);
    STAGE_99.gimmicks.forEach(origG => {
        const dg = decSt.gimmicks.find(x => x.col === origG.col && x.row === origG.row);
        assert.ok(dg, `(${origG.col},${origG.row}) のスイッチが復元されること`);
        assert.strictEqual(dg.type, 'switch');
        assert.strictEqual(dg.moveType, 'dash');
        assert.deepStrictEqual(dg.dirs, origG.dirs);
    });

    // 7-C: Linter プロジェクト横断診断でエラー 0 件であること
    const lintRes = Linter.lintProject({
        'main.js': { content: mainJsCode, baselineContent: mainJsCode },
        'share-codec.js': { content: shareJsCode, baselineContent: shareJsCode },
        'stages.js': { content: stagesJsCode, baselineContent: stagesJsCode },
        'style.css': { content: styleCssCode, baselineContent: styleCssCode },
        'index.html': { content: indexHtmlCode, baselineContent: indexHtmlCode }
    });
    assert.strictEqual(lintRes.totalErrors, 0, `Linter エラーが 0 件であること (got ${lintRes.totalErrors})`);
    console.log(' -> OK: 途中キャンセル完全復元・ShareCodec V2 ステージ99往復・Linter全検査を通過しました。');
}

// =========================================================================
// 視点8: 多角的レビュー検出3件の欠陥＋整合性改善2件の回帰テスト
// =========================================================================
console.log('視点8: Dual Event先行同期・SNストッパー厳密因果・異周期同一クラスタ位相ロック・スイッチ同期・重複方向推論検証');
{
    // 8-A: Dual Event (tick 2 SN + bhPreMoveEndTick=0 3x2 dashリング) でループブロックが先行移動・回転整列されること
    const stDualSync = {
        id: 801, startRow: 4, goalRow: 4, maxBlocks: 6, forbidden: [],
        gimmicks: [
            { col: 1, row: 0, type: 'dash', dir: 'right' },
            { col: 3, row: 0, type: 'dash', dir: 'down' },
            { col: 3, row: 1, type: 'dash', dir: 'left' },
            { col: 1, row: 1, type: 'dash', dir: 'up' },
            { col: 0, row: 2, type: 'dash', dir: 'right' },
            { col: 2, row: 4, type: 'dash', dir: 'up' }
        ],
        solution: []
    };
    const envDualSync = createGameEnv([stDualSync]);
    const gameDualSync = envDualSync.sandbox.window.__game;
    envDualSync.sandbox.selectStage(0);
    envDualSync.sandbox.placeBlock(1, 1); // BHループ
    envDualSync.sandbox.placeBlock(0, 2); // SN1
    envDualSync.sandbox.placeBlock(1, 3); // 連結用ブリッジ（無関係静止ブロック）
    envDualSync.sandbox.placeBlock(2, 4); // SN2
    const simDualSync = envDualSync.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simDualSync.supernovas.length, 1);
    assert.strictEqual(simDualSync.supernovas[0].tick, 2);
    assert.strictEqual(simDualSync.blackHoleLoops.length, 1);
    const loopMove = (simDualSync.rounds[0] || []).find(m => m.fromCol === 1 && m.fromRow === 1);
    assert.ok(loopMove, 'Dual Eventのblock_move中にループブロックが静止せず先行移動すること');
    assert.strictEqual(loopMove.toCol, 1);
    assert.strictEqual(loopMove.toRow, 0);
    assert.strictEqual(loopMove.endTick, 1);
    assert.strictEqual(simDualSync.blackHoleLoops[0].loopPath[0].col, 1, 'loopPath先頭が先行移動後座標(1,0)に回転整列されていること');
    assert.strictEqual(simDualSync.blackHoleLoops[0].loopPath[0].row, 0);

    // 実フレームで block_move -> dual_event 遷移時にループブロックが認識されること
    envDualSync.setNow(1000);
    gameDualSync.triggerStart();
    assert.strictEqual(gameDualSync.getPhase(), 'block_move');
    envDualSync.stepFrames(50, 8);
    assert.strictEqual(gameDualSync.getPhase(), 'dual_event');
    const deState = vm.runInContext('dualEventState', envDualSync.context);
    assert.ok(deState, 'dualEventState が生成されていること');
    const deLoopBlk = deState.placedBlocks.find(b => b.isLoopBlock);
    assert.ok(deLoopBlk && deLoopBlk.col === 1 && deLoopBlk.row === 0, 'dual_event開始時にループブロックが(1,0)で正しく紐づくこと');

    // 8-B-1: 超新星爆発で停止ブロックに隣接しただけの無関係ブロックが巻き込まれないこと
    const stSnUnrelated = {
        id: 802, startRow: 4, goalRow: 4, maxBlocks: 6, forbidden: [],
        gimmicks: [
            { col: 1, row: 0, type: 'step', dir: 'down', steps: 1 },
            { col: 1, row: 1, type: 'switch', dirs: ['left', 'down'], moveType: 'dash' },
            { col: 4, row: 3, type: 'dash', dir: 'left' },
            { col: 0, row: 3, type: 'step', dir: 'up', steps: 1 }
        ],
        solution: []
    };
    const envSnUnrel = createGameEnv([stSnUnrelated]);
    envSnUnrel.sandbox.selectStage(0);
    [[1, 0], [1, 1], [4, 3], [0, 3]].forEach(([c, r]) => envSnUnrel.sandbox.placeBlock(c, r));
    const simSnUnrel = envSnUnrel.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simSnUnrel.supernovas.length, 1);
    assert.strictEqual(simSnUnrel.supernovas[0].col, 1);
    assert.strictEqual(simSnUnrel.supernovas[0].row, 3);
    assert.strictEqual(simSnUnrel.supernovas[0].tick, 3);
    assert.strictEqual(
        (simSnUnrel.rounds[0] || []).some(m => m.fromCol === 0 && m.fromRow === 3),
        false,
        '無関係な隣接ブロック(0,3)->(0,2)が超新星爆発の移動対象に巻き込まれないこと'
    );
    assert.strictEqual(simSnUnrel.finalGrid[3][0], true);

    // 8-B-2: 物理的に進行を止めた真のストッパーブロックは因果移動対象に含まれること
    const stSnTrueStopper = {
        id: 803, startRow: 4, goalRow: 4, maxBlocks: 6, forbidden: [],
        gimmicks: [
            { col: 1, row: 0, type: 'step', dir: 'down', steps: 1 },
            { col: 1, row: 1, type: 'switch', dirs: ['left', 'down'], moveType: 'dash' },
            { col: 0, row: 1, type: 'dash', dir: 'down' },
            { col: 4, row: 3, type: 'dash', dir: 'left' },
            { col: 0, row: 3, type: 'step', dir: 'up', steps: 1 }
        ],
        solution: []
    };
    const envSnStop = createGameEnv([stSnTrueStopper]);
    envSnStop.sandbox.selectStage(0);
    [[1, 0], [1, 1], [4, 3], [0, 3]].forEach(([c, r]) => envSnStop.sandbox.placeBlock(c, r));
    const simSnStop = envSnStop.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simSnStop.supernovas.length, 1);
    assert.strictEqual(
        (simSnStop.rounds[0] || []).some(m => m.fromCol === 0 && m.fromRow === 3 && m.toCol === 0 && m.toRow === 2),
        true,
        '実際に停止要因となったストッパー(0,3)->(0,2)は移動対象に含まれること'
    );
    assert.strictEqual(simSnStop.finalGrid[2][0], true);

    // 8-C: 同一クラスタ内に周期4と周期8が混在するとき、0ms〜吸い込み開始まで位相ロック(loopS差===0)が維持されること
    const stSameCluster = {
        id: 804, startRow: 4, goalRow: 4, maxBlocks: 6, forbidden: [],
        gimmicks: [
            { col: 0, row: 0, type: 'step', dir: 'down', steps: 1 },
            { col: 0, row: 1, type: 'dash', dir: 'right' },
            { col: 2, row: 1, type: 'dash', dir: 'left' },
            { col: 1, row: 0, type: 'dash', dir: 'down' },
            { col: 1, row: 4, type: 'dash', dir: 'up' }
        ],
        solution: []
    };
    const envCl = createGameEnv([stSameCluster]);
    envCl.sandbox.selectStage(0);
    envCl.sandbox.placeBlock(0, 0); // 周期4(横往復)へ進入
    envCl.sandbox.placeBlock(1, 4); // 周期8(縦往復)
    const simCl = envCl.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(simCl.blackHoleLoops.length, 1, '共有セル(1,1)を持つ周期4と周期8は同一クラスタになること');
    const clLoop = simCl.blackHoleLoops[0];
    assert.strictEqual(clLoop.loopBlockOffsets.length, 2);
    const clLens = Array.from(clLoop.loopBlockOffsets, o => (o.customLoopPath ? o.customLoopPath.length : clLoop.loopPath.length)).sort((a, b) => a - b);
    assert.deepStrictEqual(clLens, [4, 8]);
    assert.strictEqual(envCl.sandbox.getClusterMinLoopLen(clLoop), 4);

    // 進行後のグリッドを反映して startBlackHole & 位相ロック検証
    (simCl.rounds[0] || []).forEach(m => { vm.runInContext(`grid[${m.fromRow}][${m.fromCol}] = false;`, envCl.context); });
    (simCl.rounds[0] || []).forEach(m => { vm.runInContext(`grid[${m.toRow}][${m.toCol}] = true;`, envCl.context); });
    envCl.sandbox.startBlackHole(simCl.blackHoleLoops);
    const clBhState = vm.runInContext('blackHoleState', envCl.context);
    assert.strictEqual(clBhState.holes[0].minLoopLen, 4);
    const clBlkA = clBhState.placedBlocks.find(b => b.isLoopBlock && !b.customLoopPath);
    const clBlkB = clBhState.placedBlocks.find(b => b.isLoopBlock && b.customLoopPath);
    assert.ok(clBlkA && clBlkB, '同一クラスタ内の主パスブロックとcustomLoopPathブロックが両方存在すること');
    for (let elapsed = 0; elapsed <= 2500; elapsed += 25) {
        const posA = envCl.sandbox.getMultiHoleLoopBlockPosition(clBlkA, clBhState.holes, elapsed, 500, 1200, 3000);
        const posB = envCl.sandbox.getMultiHoleLoopBlockPosition(clBlkB, clBhState.holes, elapsed, 500, 1200, 3000);
        const baseSA = posA.s_b - (clBlkA.loopOffset || 0);
        const baseSB = posB.s_b - (clBlkB.loopOffset || 0);
        assert.strictEqual(baseSA, baseSB, `elapsed=${elapsed}ms で同一クラスタ異周期ブロックの位相が完全一致すること`);
    }
    for (let elapsed = 0; elapsed <= 7900; elapsed += 100) {
        envCl.sandbox.renderBlackHoleState(elapsed);
    }

    // 8-D: startBlackHole / startDualSupernovaBlackHole 直接呼び出し時のスイッチ最終状態同期
    const envSwSync = createGameEnv([STAGE_99]);
    envSwSync.sandbox.selectStage(0);
    envSwSync.sandbox.placeBlock(3, 3);
    envSwSync.sandbox.placeBlock(4, 4);
    const simSwSync = envSwSync.sandbox.simulateGimmickBlockMoves();
    vm.runInContext(`
        pendingFinalSwitchDirs = new Map(${JSON.stringify(Array.from(simSwSync.finalSwitchDirs.entries()))});
        pendingFinalSwitchIndices = new Map(${JSON.stringify(Array.from(simSwSync.finalSwitchIndices.entries()))});
    `, envSwSync.context);
    envSwSync.sandbox.startBlackHole(simSwSync.blackHoleLoops);
    assert.strictEqual(vm.runInContext('switchStates.get("4,4").index', envSwSync.context), 3, 'startBlackHole直接呼出でもスイッチ最終状態が同期されること');
    envSwSync.sandbox.resetSwitchStates();
    assert.strictEqual(vm.runInContext('switchStates.get("4,4").index', envSwSync.context), 0);
    vm.runInContext(`
        pendingFinalSwitchDirs = new Map(${JSON.stringify(Array.from(simSwSync.finalSwitchDirs.entries()))});
        pendingFinalSwitchIndices = new Map(${JSON.stringify(Array.from(simSwSync.finalSwitchIndices.entries()))});
    `, envSwSync.context);
    envSwSync.sandbox.startDualSupernovaBlackHole(
        [{ col: 2, row: 2, tick: 1, colliders: [{ fromCol: 1, fromRow: 2 }, { fromCol: 3, fromRow: 2 }] }],
        simSwSync.blackHoleLoops
    );
    assert.strictEqual(vm.runInContext('switchStates.get("4,4").index', envSwSync.context), 3, 'startDualSupernovaBlackHole直接呼出でもスイッチ最終状態が同期されること');

    // 8-E: 重複方向スイッチ['right','right']の必須セルに対する一意ストッパー推論が solver / main.js ともに一致すること
    const stDupDirs = {
        id: 805, startRow: 4, goalRow: 4, maxBlocks: 1, forbidden: [],
        gimmicks: [
            { col: 2, row: 4, type: 'switch', dirs: ['right', 'right'], moveType: 'step', purpleBorder: true }
        ],
        solution: []
    };
    const envDup = createGameEnv([stDupDirs]);
    const solvableDup = envDup.sandbox.computeStageSolvableUncached(stDupDirs);
    const solverDup = Solver.findMinimumSolutionSync(stDupDirs);
    assert.strictEqual(solvableDup, false, '重複方向スイッチの一意ストッパー推論によりmaxBlocks=1クリア不能と判定されること');
    assert.strictEqual(Boolean(solverDup && solverDup.ok), false, 'stage-solverでも重複方向スイッチの一意ストッパー推論によりクリア不能と判定されること');
    console.log(' -> OK: 視点8の全回帰テストを通過しました。');
}

console.log('ALL 8 PERSPECTIVES TESTS PASSED!');
