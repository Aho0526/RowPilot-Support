// 包括的リグレッションテスト: スイッチブロック・連星ブラックホール・レーザー・ルート判定・UI/入力・エディタ・リンター
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const gameDir = path.resolve(__dirname, '..');
const mainJsCode = fs.readFileSync(path.join(gameDir, 'main.js'), 'utf8');
const stagesJsCode = fs.readFileSync(path.join(gameDir, 'stages.js'), 'utf8');
const solverCode = fs.readFileSync(path.join(gameDir, 'editor', 'stage-solver.js'), 'utf8');
const linterCode = fs.readFileSync(path.join(gameDir, 'editor', 'linter.js'), 'utf8');
const stickyCode = fs.readFileSync(path.join(gameDir, 'editor', 'sticky-scroll.js'), 'utf8');

function createFullGameSandbox(stagesOverride, opts = {}) {
    const mockEls = new Map();
    const docListeners = {};
    const winListeners = {};
    const makeClassList = () => {
        const set = new Set();
        return {
            add: (...cls) => cls.forEach(c => set.add(c)),
            remove: (...cls) => cls.forEach(c => set.delete(c)),
            toggle: (c, f) => { if (f === undefined) { set.has(c) ? set.delete(c) : set.add(c); } else if (f) set.add(c); else set.delete(c); },
            contains: c => set.has(c)
        };
    };
    const makeEl = (id, tagName = 'DIV') => {
        const labelEl = { textContent: '' };
        const el = {
            id,
            tagName,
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
    const mockCtx = {
        clearRect: () => {}, save: () => {}, restore: () => {}, translate: () => {},
        scale: () => {}, rotate: () => {}, beginPath: () => {}, rect: () => {},
        roundRect: () => {}, fillRect: () => {}, strokeRect: () => {},
        moveTo: () => {}, lineTo: () => {}, closePath: () => {},
        fill: () => {}, stroke: () => {}, arc: () => {}, ellipse: () => {},
        quadraticCurveTo: () => {}, clip: () => {},
        fillText: () => {}, strokeText: () => {},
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

    const lsMap = new Map();
    const timeoutCbs = [];
    const intervalCbs = [];
    let nextTimerId = 1;
    let nowMs = 1000;

    const winObj = {
        addEventListener: (ev, fn) => {
            winListeners[ev] = winListeners[ev] || [];
            winListeners[ev].push(fn);
        },
        removeEventListener: () => {},
        location: { search: opts.search || '', hash: opts.hash || '', pathname: '/edu/game/' },
        history: { replaceState: () => {} },
        innerWidth: 1200,
        innerHeight: 800,
        __redirectToEditorHook: () => {}
    };
    winObj.self = winObj;
    winObj.top = opts.inIframe ? {} : winObj;
    winObj.frameElement = opts.inIframe ? {} : null;

    const sandbox = {
        window: winObj,
        URLSearchParams,
        setTimeout: (fn, ms) => { const id = nextTimerId++; timeoutCbs.push({ id, fn, ms }); return id; },
        clearTimeout: () => {},
        setInterval: (fn, ms) => { const id = nextTimerId++; intervalCbs.push({ id, fn, ms }); return id; },
        clearInterval: id => {
            const idx = intervalCbs.findIndex(x => x.id === id);
            if (idx !== -1) intervalCbs.splice(idx, 1);
        },
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
        localStorage: {
            getItem: k => lsMap.has(k) ? lsMap.get(k) : null,
            setItem: (k, v) => lsMap.set(k, String(v)),
            removeItem: k => lsMap.delete(k)
        },
        sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        document: {
            activeElement: null,
            getElementById: id => mockEls.get(id) || null,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: tag => makeEl(tag + '_dyn', tag.toUpperCase()),
            body: { style: {}, dataset: {}, classList: makeClassList(), appendChild: () => {}, removeChild: () => {} },
            documentElement: { style: {}, classList: makeClassList() },
            addEventListener: (ev, fn) => {
                docListeners[ev] = docListeners[ev] || [];
                docListeners[ev].push(fn);
            }
        },
        performance: { now: () => nowMs },
        STAGES: stagesOverride,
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
        winListeners,
        timeoutCbs,
        intervalCbs,
        setNow: t => { nowMs = t; }
    };
}

// ==========================================================
// Test 1: 動画報告 (8スイッチ同心リング + 連星離角 + 終了時スイッチ初期化)
// ==========================================================
console.log('Test 1: 8スイッチ同心2重ループ・連星分離オフセット・finishBlackHole初期化検証');
{
    const st99 = {
        id: 99,
        title: 'ステージ 99',
        subtitle: 'スイッチ無限ループ検証',
        maxBlocks: 25,
        targetBlocks: 6,
        startRow: 3,
        goalRow: 1,
        hasCeiling: false,
        forbidden: [],
        gimmicks: [
            { col: 0, row: 0, type: 'switch', dirs: ['down', 'right'], moveType: 'dash' },
            { col: 4, row: 0, type: 'switch', dirs: ['left', 'down'], moveType: 'dash' },
            { col: 4, row: 4, type: 'switch', dirs: ['up', 'left'], moveType: 'dash' },
            { col: 0, row: 4, type: 'switch', dirs: ['right', 'up'], moveType: 'dash' },
            { col: 1, row: 1, type: 'switch', dirs: ['down', 'right'], moveType: 'dash' },
            { col: 3, row: 1, type: 'switch', dirs: ['left', 'down'], moveType: 'dash' },
            { col: 3, row: 3, type: 'switch', dirs: ['up', 'left'], moveType: 'dash' },
            { col: 1, row: 3, type: 'switch', dirs: ['right', 'up'], moveType: 'dash' }
        ],
        solution: [],
        legends: []
    };
    const sb = createFullGameSandbox([st99]);
    sb.sandbox.selectStage(0);
    sb.sandbox.placeBlock(3, 1);
    sb.sandbox.placeBlock(4, 0);

    const sim = sb.sandbox.simulateGimmickBlockMoves();
    assert.strictEqual(sim.supernovas.length, 0, '同心2重リングが交差しなければ超新星爆発しない');
    assert.strictEqual(sim.blackHoleLoops.length, 2, '外側リングと内側リングで2つのBHループを検出する');

    sb.setNow(1000);
    sb.sandbox.startBlackHole(sim.blackHoleLoops);
    const bhState = vm.runInContext('blackHoleState', sb.context);
    assert.strictEqual(bhState.isMulti, true, '2体連星モードで動作すること');
    const tl = bhState.timeline;
    const plan = sb.sandbox.getBinaryMergePlan(bhState.holes, tl.T_GENESIS, tl.TM);
    sb.sandbox.evaluateHierarchicalBinaryBlackHoles(plan.T_GROW_END + 10, bhState.holes, bhState.midCenterX, bhState.midCenterY, tl.T_GENESIS, tl.TM, tl.BH_COLLAPSE_START, tl.BH_COLLAPSE_END);
    const distInit = Math.hypot((bhState.holes[0].curX - bhState.holes[1].curX), (bhState.holes[0].curY - bhState.holes[1].curY));
    assert.ok(distInit >= 40, `同心連星でも初期離角が確保されること (got dist=${distInit})`);

    sb.sandbox.finishBlackHole();
    assert.strictEqual(sb.sandbox.window.__game.getPhase(), 'place');
    const switchMap = vm.runInContext('switchStates', sb.context);
    assert.strictEqual(switchMap.get('4,0').index, 0, 'finishBlackHole 後にスイッチ状態が初期位置 (index 0) に戻ること');
    assert.strictEqual(sb.mockEls.get('blockCountVal').textContent, '0 / 25', '配置数バッジが 0 / 25 に戻ること');
    assert.strictEqual(sb.mockEls.get('resetBtn').querySelector('.btn-main-label').textContent, 'リセット');
    console.log(' -> OK: 8スイッチ同心リングの2連星分離とfinishBlackHole後のリセットを確認しました。');
}

// ==========================================================
// Test 2: 異周期ループの超新星衝突 & 同ティック出発/到着スイッチサブステップ
// ==========================================================
console.log('Test 2: 異周期隣接ループ衝突と出発時スイッチ切り替えサブステップ検証');
{
    const stCross = {
        id: 201,
        title: '異周期衝突',
        startRow: 4,
        goalRow: 4,
        maxBlocks: 10,
        forbidden: [],
        gimmicks: [
            // ブロックA: (0,0)<->(1,0) 周期2
            { col: 0, row: 0, type: 'step', dir: 'right', steps: 1 },
            { col: 1, row: 0, type: 'step', dir: 'left', steps: 1 },
            // ブロックB: (1,1)->(1,0)->(2,0)->(2,1) 4マス周期だが (1,0) でAと衝突する
            { col: 1, row: 1, type: 'step', dir: 'up', steps: 1 },
            { col: 2, row: 0, type: 'step', dir: 'down', steps: 1 },
            { col: 2, row: 1, type: 'step', dir: 'left', steps: 1 }
        ],
        solution: []
    };
    const sb = createFullGameSandbox([stCross]);
    sb.sandbox.placeBlock(0, 0);
    sb.sandbox.placeBlock(1, 1);
    const sim = sb.sandbox.simulateGimmickBlockMoves();
    assert.ok(sim.supernovas.length >= 1, '共有セルで衝突する異周期ループは超新星爆発と判定されること');

    // スイッチ初期セルからの出発 (isDeparture) と到着が同一ティックで起きる場合
    const stSub = {
        id: 202,
        title: '同ティック切替',
        startRow: 4,
        goalRow: 4,
        maxBlocks: 5,
        forbidden: [],
        gimmicks: [
            { col: 0, row: 0, type: 'switch', dirs: ['right', 'down', 'left'], moveType: 'step' }
        ],
        solution: []
    };
    const sbSub = createFullGameSandbox([stSub]);
    sbSub.sandbox.placeBlock(0, 0);
    sbSub.sandbox.placeBlock(0, 1); // 連結のため隣接
    const simSub = sbSub.sandbox.simulateGimmickBlockMoves();
    assert.ok(simSub.switchEvents.length >= 1 && simSub.switchEvents[0].isDeparture === true, '初期スイッチ上の出発は isDeparture: true になる');
    vm.runInContext('pendingSwitchEvents = ' + JSON.stringify(simSub.switchEvents), sbSub.context);
    sbSub.sandbox.applySwitchStatesUpToTick(0.6);
    const swAfterDep = vm.runInContext('switchStates', sbSub.context).get('0,0');
    assert.strictEqual(swAfterDep.currentDir, 'down', 'tick 0.6 の時点で出発時のスイッチ切替が描画へ反映される');
    console.log(' -> OK: 異周期衝突と isDeparture サブステップ反映を確認しました。');
}

function loadStageSolver() {
    return require('../editor/stage-solver.js');
}

// ==========================================================
// Test 3: 横レーザー落下即ジャンプ被弾・goalRow-1単調増加・col0壁衝突位置
// ==========================================================
console.log('Test 3: 横レーザー落下即ジャンプ被弾・goalRow-1単調性・col0壁衝突検証');
{
    const Solver = loadStageSolver();

    // 3-A: row=3 左壁(col=0,side='left')の横レーザーに、(0,4)へ落下着地した直後 x=0 から即 (1,3) へジャンプするケース
    // 旧コードでは fall が beamY(row=3中心)を跨がず、続く jump 区間で walkingInside が除外されゴールまで素通りできていた
    const stFallJumpLaser = {
        id: 203,
        startRow: 1,
        goalRow: 2,
        maxBlocks: 6,
        forbidden: [],
        gimmicks: [],
        lasers: [{ col: 0, row: 3, side: 'left' }],
        solution: []
    };
    const sbLaser = createFullGameSandbox([stFallJumpLaser]);
    sbLaser.sandbox.placeBlock(0, 4);
    sbLaser.sandbox.placeBlock(1, 3);
    sbLaser.sandbox.placeBlock(2, 3);
    sbLaser.sandbox.placeBlock(3, 3);
    sbLaser.sandbox.placeBlock(4, 3);
    const route = sbLaser.sandbox.solveRoute();
    const lastKf = route[route.length - 1];
    assert.strictEqual(lastKf.type, 'fail', '落下着地後に同一座標から即ジャンプしても横レーザーで fail になること');
    assert.ok(lastKf.laserHit && lastKf.laserHit.orientation === 'horizontal', 'laserHit が設定されること');
    assert.strictEqual(lastKf.x, 0, `着地即ジャンプ地点 x=0 で横レーザーに被弾すること (got x=${lastKf.x})`);

    const solverRes = Solver.validateSolution(
        stFallJumpLaser,
        [{ col: 0, row: 4 }, { col: 1, row: 3 }, { col: 2, row: 3 }, { col: 3, row: 3 }, { col: 4, row: 3 }]
    );
    assert.strictEqual(solverRes.ok, false, 'stage-solver も同ケースを未クリア(レーザー被弾)と判定すること');
    assert.strictEqual(solverRes.reasonCode, 'laser');

    // 3-B: goalRow - 1 からの落下ゴールキーフレームが t 単調増加かつ x 後退なし
    const stGoalDrop = {
        id: 204, startRow: 1, goalRow: 2, maxBlocks: 5,
        forbidden: [], gimmicks: [], solution: []
    };
    const sbDrop = createFullGameSandbox([stGoalDrop]);
    for (let c = 0; c < 5; c++) sbDrop.sandbox.placeBlock(c, 2); // height 1 上を歩いてゴール2へ1段落下
    const dropRoute = sbDrop.sandbox.solveRoute();
    assert.strictEqual(dropRoute[dropRoute.length - 1].type, 'done');
    for (let i = 1; i < dropRoute.length; i++) {
        assert.ok(dropRoute[i].time > dropRoute[i - 1].time, `keyframe time must strictly increase at ${i}`);
        assert.ok(dropRoute[i].x >= dropRoute[i - 1].x - 1e-6, `keyframe x must not warp backward at ${i}`);
    }

    // 3-C: col=0 2段壁の衝突X座標が -0.65 (col 0 手前) まで進むこと
    const stWall0 = {
        id: 205, startRow: 3, goalRow: 3, maxBlocks: 4,
        forbidden: [], gimmicks: [], solution: []
    };
    const sbW0 = createFullGameSandbox([stWall0]);
    sbW0.sandbox.placeBlock(0, 3);
    sbW0.sandbox.placeBlock(0, 2);
    const w0Route = sbW0.sandbox.solveRoute();
    const w0Last = w0Route[w0Route.length - 1];
    assert.strictEqual(w0Last.type, 'fail');
    assert.ok(Math.abs(w0Last.x - (-0.65)) < 1e-6, `col=0壁衝突xが -0.65 になること (got ${w0Last.x})`);
    console.log(' -> OK: 横レーザー・goalRow-1・col0壁衝突の全ルート整合性を確認しました。');
}

// ==========================================================
// Test 4: ソルバーの天井なし y=-1 歩行 & steps:2 ギミック解決
// ==========================================================
console.log('Test 4: ソルバー天井なし(curY=-1)歩行 & steps:2 ギミック解決検証');
{
    const Solver = loadStageSolver();

    // 天井なし: row=0 の上に乗って (curY=-1) ゴール行0手前から落下クリア
    const stCeilingWalk = {
        id: 206, startRow: 0, goalRow: 1, hasCeiling: false, maxBlocks: 5,
        forbidden: [], gimmicks: [], solution: []
    };
    const resCeil = Solver.findMinimumSolutionSync(stCeilingWalk);
    assert.strictEqual(resCeil.found, true, '天井なしで row=0 ブロック上の curY=-1 歩行解を発見できること');

    // steps: 2 ステップスライドで禁止マス (4,4) に足場を届けるステージ
    const stStep2 = {
        id: 207, startRow: 3, goalRow: 3, maxBlocks: 5,
        forbidden: [{ col: 4, row: 4 }, { col: 4, row: 3 }, { col: 3, row: 4 }],
        gimmicks: [{ col: 2, row: 4, type: 'step', dir: 'right', steps: 2, purpleBorder: true }],
        lasers: [],
        solution: []
    };
    const step2Coords = [{ col: 0, row: 4 }, { col: 1, row: 4 }, { col: 2, row: 3 }, { col: 3, row: 3 }, { col: 2, row: 4 }];
    const step2Res = Solver.validateSolution(stStep2, step2Coords);
    assert.strictEqual(step2Res.ok, true, 'steps:2 で (2,4) -> (4,4) に移動してゴール到達できること');
    const step2Min = Solver.findMinimumSolutionSync(stStep2);
    assert.strictEqual(step2Min.found, true, 'steps:2 ギミックを含めた最小解をソルバーが探索できること');
    console.log(' -> OK: 天井なし curY=-1 歩行と steps:2 判定を確認しました。');
}

// ==========================================================
// Test 5: クリアモーダル星評価・リトライ初期化・キーボード保護・targetBlocks:0
// ==========================================================
console.log('Test 5: クリア評価・リトライ・修飾キー/Shift保護・targetBlocks:0 検証');
{
    const stStar = {
        id: 208,
        title: 'スター検証',
        subtitle: '',
        maxBlocks: 3,
        targetBlocks: 0,
        startRow: 3,
        goalRow: 3,
        forbidden: [],
        gimmicks: [],
        solution: [{ col: 0, row: 4 }]
    };
    const sb = createFullGameSandbox([stStar]);
    const game = sb.sandbox.window.__game;
    game.selectStage(0);

    // targetBlocks: 0 の保存・評価確認
    const res1 = sb.sandbox.saveStageResult(0, { cleared: true, blocksPlaced: 0, usedHint: false });
    assert.strictEqual(res1.targetBlocks, 0, 'targetBlocks: 0 がフォールバックされず 0 として扱われること');
    assert.strictEqual(res1.currentStars.star2, true);
    assert.strictEqual(res1.currentStars.star3, true);

    // 2回目はヒント有り＋超過配置でクリア -> showClear の演出クラスは今回の currentStars を使う
    vm.runInContext('usedHintInStage = true; placedBlocksAtStart = 2;', sb.context);
    sb.sandbox.showClear();
    assert.strictEqual(vm.runInContext('clearCountdownTimer', sb.context), null, '最終ステージ(単一ステージ)では自動クローズ用の clearCountdownTimer を起動しないこと');
    assert.strictEqual(vm.runInContext('clearStarTimers.length', sb.context), 3, '星点灯タイマー3件が clearStarTimers に記録されること');
    // 順次点灯タイマー (60ms, 280ms, 500ms) を手動発火
    sb.timeoutCbs.forEach(t => t.fn());
    assert.ok(sb.mockEls.get('starItem1').classList.contains('achieved'));
    assert.ok(sb.mockEls.get('starItem2').classList.contains('missed'), '今回は targetBlocks:0 を超えているため star2 は missed');
    assert.ok(sb.mockEls.get('starItem3').classList.contains('missed'), '今回はヒント使用のため累計に関わらず star3 は missed');
    sb.sandbox.closeClearModal();
    assert.strictEqual(vm.runInContext('clearStarTimers.length', sb.context), 0, 'closeClearModal 時に保留中の星タイマーがクリアされること');

    // clear フェーズ中に triggerReset -> 盤面クリアかつ usedHintInStage=false
    vm.runInContext("phase = 'clear'; grid[4][0] = true; usedHintInStage = true;", sb.context);
    game.triggerReset();
    assert.strictEqual(game.getPhase(), 'place');
    assert.strictEqual(game.getGrid()[4][0], false, 'クリア後のやり直しでブロックが全クリアされること');
    assert.strictEqual(vm.runInContext('usedHintInStage', sb.context), false, 'リトライ時に usedHintInStage が初期化されること');

    // Cmd+R と Shift 単体押しで盤面がリセットされないこと
    sb.sandbox.placeBlock(0, 4);
    const keydownFns = sb.winListeners.keydown || [];
    let preventedCmdR = false;
    keydownFns.forEach(fn => fn({ key: 'r', code: 'KeyR', metaKey: true, ctrlKey: false, altKey: false, preventDefault() { preventedCmdR = true; } }));
    assert.strictEqual(preventedCmdR, false, 'Cmd+R はブラウザショートカットへ素通しされること');
    assert.strictEqual(game.getGrid()[4][0], true, 'Cmd+R (key=r) でブロックが配置/変更されないこと');

    keydownFns.forEach(fn => fn({ key: 'Shift', code: 'ShiftLeft', metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} }));
    assert.strictEqual(game.getGrid()[4][0], true, 'Shiftキーで誤ってリセットされないこと');
    console.log(' -> OK: スター判定・クリア後リトライ・修飾キー/Shift保護・targetBlocks:0 を確認しました。');
}

// ==========================================================
// Test 6: StickyScroll 無効化・Linter ブロックコメント＆dir検証・Undo履歴保持確認
// ==========================================================
console.log('Test 6: StickyScroll setEnabled / Linter ブロックコメント&dir検証 / IDEロードUndo確認');
{
    // 6-A: StickyScroll setEnabled(false)
    const stickyContainer = { style: { display: 'none' }, addEventListener: () => {} };
    const stickyLines = { innerHTML: '', children: [], appendChild: () => {}, style: {} };
    const stickyWin = {
        document: {
            getElementById: id => id === 'editor-sticky-scroll-container' ? stickyContainer : (id === 'sticky-scroll-lines' ? stickyLines : null)
        }
    };
    stickyWin.window = stickyWin;
    vm.runInNewContext(stickyCode, stickyWin);
    const ssc = new stickyWin.StickyScrollController();
    ssc.init({ isEnabled: true });
    ssc.updateFile('stages.js', 'const STAGES = [\n  {\n    id: 1,\n    title: "a",\n    maxBlocks: 1,\n    startRow: 0,\n    goalRow: 0\n  }\n];', 'js');
    ssc.setEnabled(false);
    ssc.updateScroll(100, 0);
    assert.strictEqual(stickyContainer.style.display, 'none', 'setEnabled(false) 中はスクロールしても非表示のままになる');

    // 6-B: Linter のブロックコメントコロン許容 & maxBlocks:0 許容 & dir欠如エラー
    const linterWin = {};
    linterWin.window = linterWin;
    vm.runInNewContext(linterCode, linterWin);
    const Linter = linterWin.Linter;

    const cleanBlockCommentCode = `/* 注意: サンプル: 値: 123 */\nconst STAGES = [{\n  id: 1, title: 'T', subtitle: '', maxBlocks: 0, startRow: 2, goalRow: 2,\n  forbidden: [], gimmicks: [], solution: [], legends: []\n}];`;
    const cleanIssues = Linter.lint('stages.js', cleanBlockCommentCode, {});
    assert.strictEqual(cleanIssues.filter(x => x.severity === 'error').length, 0, '/* : */ コメントと maxBlocks:0 でエラーが出ないこと: ' + JSON.stringify(cleanIssues));

    const missingDirCode = `const STAGES = [{\n  id: 1, title: 'T', subtitle: '', maxBlocks: 1, startRow: 2, goalRow: 2,\n  forbidden: [], gimmicks: [{ col: 0, row: 0, type: 'dash' }], solution: [], legends: []\n}];`;
    const missingDirIssues = Linter.lint('stages.js', missingDirCode, {});
    assert.ok(missingDirIssues.some(x => x.severity === 'error' && x.message.includes('dir')), 'dash の dir 欠落がエラー検出されること');

    // 6-C: ide.js で loadRealFiles 完了時に fileHistory を初期化していること
    const ideSrc = fs.readFileSync(path.join(gameDir, 'editor', 'ide.js'), 'utf8');
    assert.ok(ideSrc.includes("if (!files[key].isSystemFile && (!fileHistory[key] || fileHistory[key].undo.length <= 1))"), 'loadRealFiles に実ファイルUndo基点リセットが存在すること');

    // 6-D: StickyScroll init({ isEnabled: () => false }) 関数渡し時に初期無効化されること
    const sscFn = new stickyWin.StickyScrollController();
    sscFn.init({ isEnabled: () => false });
    sscFn.updateFile('stages.js', 'const STAGES = [\n  {\n    id: 1,\n    title: "a",\n    maxBlocks: 1,\n    startRow: 0,\n    goalRow: 0\n  }\n];', 'js');
    sscFn.updateScroll(120, 0);
    assert.strictEqual(stickyContainer.style.display, 'none', 'isEnabled 関数が false を返す場合はスクロールしても非表示のままになる');
    console.log(' -> OK: StickyScroll / Linter / IDE Undo 初期化の全検証を通過しました。');
}

// ==========================================================
// Test 7: Tick-1 即時超新星での初期スイッチ出発切替 & ShareCodec switch 2..4 方向バリデーション
// ==========================================================
console.log('Test 7: Tick-1 即時超新星でのスイッチ出発切替 & ShareCodec switch 2..4 方向検証');
{
    // 7-A: 初期配置されたスイッチ (0,0) から右へ飛び出し、(2,0) から左へ飛び出したブロックと tick 1 で (1,0) 即時超新星衝突
    // (0,1)-(1,1)-(2,1) で 8近傍連結を成立させる
    const stTick1Sn = {
        id: 209,
        title: 'Tick1 SN Switch',
        startRow: 3,
        goalRow: 3,
        maxBlocks: 6,
        forbidden: [],
        gimmicks: [
            { col: 0, row: 0, type: 'switch', dirs: ['right', 'down'], moveType: 'step' },
            { col: 2, row: 0, type: 'step', dir: 'left', steps: 1 }
        ],
        solution: []
    };
    const sbSn = createFullGameSandbox([stTick1Sn]);
    sbSn.sandbox.selectStage(0);
    sbSn.sandbox.placeBlock(0, 0);
    sbSn.sandbox.placeBlock(2, 0);
    sbSn.sandbox.placeBlock(0, 1);
    sbSn.sandbox.placeBlock(1, 1);
    sbSn.sandbox.placeBlock(2, 1);
    sbSn.sandbox.window.__game.triggerStart();
    assert.strictEqual(sbSn.sandbox.window.__game.getPhase(), 'supernova', 'tick 1 即時衝突で直ちに supernova フェーズへ入ること');
    const swSn = vm.runInContext('switchStates', sbSn.context).get('0,0');
    assert.strictEqual(swSn.currentDir, 'down', 'tick 1 超新星突入時点で初期スイッチの出発切替が反映されていること');

    // 7-B: ShareCodec の switch 方向数 2..4 バリデーション
    const ShareCodec = require('../share-codec.js');
    const badDirs1 = ShareCodec.encode([{
        startRow: 2, goalRow: 2, maxBlocks: 3,
        gimmicks: [{ col: 1, row: 1, type: 'switch', dirs: ['right'], moveType: 'step' }]
    }]);
    assert.strictEqual(badDirs1.ok, false, 'dirs 要素数 1 は拒否されること');
    assert.ok(badDirs1.error.includes('2 から 4'), badDirs1.error);

    const badDirs5 = ShareCodec.encode([{
        startRow: 2, goalRow: 2, maxBlocks: 3,
        gimmicks: [{ col: 1, row: 1, type: 'switch', dirs: ['up', 'right', 'down', 'left', 'up'], moveType: 'step' }]
    }]);
    assert.strictEqual(badDirs5.ok, false, 'dirs 要素数 5 は拒否されること');
    assert.ok(badDirs5.error.includes('2 から 4'), badDirs5.error);

    const badCount5 = ShareCodec.encode([{
        startRow: 2, goalRow: 2, maxBlocks: 3,
        gimmicks: [{ col: 1, row: 1, type: 'switch', dir: 'right', switchCount: 5, moveType: 'step' }]
    }]);
    assert.strictEqual(badCount5.ok, false, 'switchCount: 5 は拒否されること');
    assert.ok(badCount5.error.includes('2 から 4'), badCount5.error);
    console.log(' -> OK: Tick-1 即時超新星スイッチ反映と ShareCodec 2..4 方向バリデーションを確認しました。');
}

console.log('ALL COMPREHENSIVE BUGFIX TESTS PASSED!');
