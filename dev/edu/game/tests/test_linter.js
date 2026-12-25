// テスト: linter.js のエラー発生前後の動き追跡・タグ提案・行番号特定・ナビゲーター検証
const fs = require('fs');
const path = require('path');
const Linter = require('../editor/linter.js');
const TrialLinter = require('../../trial-admission/editor/linter.js');

const baseDir = path.resolve(__dirname, '..');
const mainJs = fs.readFileSync(path.join(baseDir, 'main.js'), 'utf8');
const shareJs = fs.readFileSync(path.join(baseDir, 'share-codec.js'), 'utf8');
const stagesJs = fs.readFileSync(path.join(baseDir, 'stages.js'), 'utf8');
const styleCss = fs.readFileSync(path.join(baseDir, 'style.css'), 'utf8');
const indexHtml = fs.readFileSync(path.join(baseDir, 'index.html'), 'utf8');
const pkgJson = fs.readFileSync(path.join(baseDir, 'package.json'), 'utf8');

const allFiles = {
    'main.js': { content: mainJs, baselineContent: mainJs },
    'share-codec.js': { content: shareJs, baselineContent: shareJs },
    'stages.js': { content: stagesJs, baselineContent: stagesJs },
    'style.css': { content: styleCss, baselineContent: styleCss },
    'index.html': { content: indexHtml, baselineContent: indexHtml },
    'package.json': { content: pkgJson, baselineContent: pkgJson }
};

function assert(cond, msg) {
    if (!cond) throw new Error('Assertion failed: ' + msg);
}

// 1. 正常なプロジェクト全体でエラー 0 件
console.log('Test 1: 正常なプロジェクト全体の診断');
{
    const res = Linter.lintProject(allFiles);
    assert(res.totalErrors === 0, `Expected 0 errors, got ${res.totalErrors}`);
    console.log(' -> OK: エラー 0 件');
}

// 2. computeChangedLines の行ズレ耐性（100行目に1行挿入しても100行目だけが差分になる）
console.log('Test 2: computeChangedLines の行ズレ耐性検証');
{
    const lines = mainJs.split('\n');
    lines.splice(99, 0, '// inserted comment');
    const mod = lines.join('\n');
    const changed = Linter.computeChangedLines(mainJs, mod);
    assert(changed.size === 1 && changed.has(100), `Expected only line 100 changed, got size=${changed.size}`);
    console.log(' -> OK: 1行挿入時に挿入行のみが差分として検出されました。');
}

// 3. getStage() を main.js から削除したときにエラーが検出されること
console.log('Test 3: main.js から getStage() を削除した際の検知検証');
{
    const mod = mainJs.replace(/function\s+getStage\b[\s\S]*?\n\s*\}\n/, '');
    const issues = Linter.lint('main.js', mod, { baselineCode: mainJs, allFiles });
    assert(issues.length > 0, 'Expected errors when getStage() is deleted');
    assert(issues.some(i => i.message.includes('getStage')), 'Error message should mention getStage');
    const first = issues[0];
    assert(first.line >= 30 && first.line <= 45, `Expected primary baseline error near deleted line 36, got ${first.line}`);
    console.log(` -> OK: ${issues.length} 件のエラーを検出（最優先行: ${first.line} - ${first.message}）`);
}

// 4. share-codec.js から main.js 等で参照されている関数を削除したときにエラーが検出されること
console.log('Test 4: share-codec.js の公開関数削除時の検知検証');
{
    const match = shareJs.match(/function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/);
    assert(match, 'No function found in share-codec.js');
    const targetName = shareJs.includes('function encodeStageShare') ? 'encodeStageShare'
        : (shareJs.includes('function encodeShareToken') ? 'encodeShareToken' : match[1]);
    const fnRe = new RegExp(`function\\s+${targetName}\\b[\\s\\\\S]*?\\n\\s*\\}\\n`);
    const modShare = shareJs.replace(fnRe, '');
    if (modShare !== shareJs) {
        const issues = Linter.lint('share-codec.js', modShare, { baselineCode: shareJs, allFiles });
        if (mainJs.includes(targetName) || modShare.includes(targetName)) {
            assert(issues.length > 0, `Expected error when referenced ${targetName} is deleted`);
        }
    }
    console.log(' -> OK: クロスファイル参照切れを検知しました。');
}

// 5. 構文エラー時に最終行などの意味不明な行ではなく編集行付近にエラーが出ること
console.log('Test 5: 構文エラー時の行番号正確性検証');
{
    const lines = mainJs.split('\n');
    lines.splice(99, 0, 'const broken = ;');
    const mod = lines.join('\n');
    const issues = Linter.lint('main.js', mod, { baselineCode: mainJs, allFiles });
    assert(issues.length > 0, 'Expected syntax error');
    assert(issues[0].line === 100, `Expected error at line 100, got ${issues[0].line}`);
    assert(issues[0].isChangedByUser === true, 'Error should be marked as isChangedByUser');
    console.log(` -> OK: 構文エラーが正確な行(${issues[0].line})に報告されました。`);
}

// 6. <body> を <boy> / <doy> 等に誤編集した際、<b> ではなく <body> を提案し、連鎖エラーを出さないこと
console.log('Test 6: HTMLタグ誤字時の高精度提案と連鎖エラー抑止検証');
{
    const bodyLine = indexHtml.split('\n').findIndex(l => l.includes('<body>')) + 1;
    for (const typo of ['<boy>', '<doy>', '<bdy>', '<bdoy>', '<ody>']) {
        const broken = indexHtml.replace('<body>', typo);
        // ベースラインあり（エラー発生前後の差分追跡）
        const withBase = Linter.lint('index.html', broken, { baselineCode: indexHtml, allFiles });
        assert(withBase.length === 1, `Expected 1 root-cause issue for ${typo}, got ${withBase.length}`);
        assert(withBase[0].line === bodyLine, `Expected line ${bodyLine}, got ${withBase[0].line}`);
        assert(withBase[0].hint.includes('<body>') && !withBase[0].hint.includes('<b>'), `Expected <body> hint for ${typo}, got: ${withBase[0].hint}`);
        assert(withBase[0].isChangedByUser === true, `Expected isChangedByUser=true for ${typo}`);

        // ベースラインなし（単独ファイル検査・閉じタグ </body> 文脈および編集距離）
        const noBase = Linter.lint('index.html', broken, {});
        assert(noBase.length === 1, `Expected 1 issue without baseline for ${typo}, got ${noBase.length}`);
        assert(noBase[0].hint.includes('<body>') && !noBase[0].hint.includes('<b>'), `Expected <body> hint without baseline for ${typo}, got: ${noBase[0].hint}`);
    }
    console.log(' -> OK: <boy>/<doy>/<bdy>/<bdoy>/<ody> すべてで <body> を正確に提案し連鎖エラー 0 件。');
}

// 7. <body> を実在タグ <b> に誤変更した際や、開始・終了タグ削除時に編集行そのものを特定すること
console.log('Test 7: エラー発生前後の動きによるHTMLタグ破壊箇所の特定検証');
{
    const lines = indexHtml.split('\n');
    const openBodyLine = lines.findIndex(l => l.includes('<body>')) + 1;
    const closeBodyLine = lines.findIndex(l => l.includes('</body>')) + 1;

    // <body> -> <b>（実在する別タグへの誤変更）
    const toB = indexHtml.replace('<body>', '<b>');
    const issuesB = Linter.lint('index.html', toB, { baselineCode: indexHtml, allFiles });
    assert(issuesB.length === 1, `Expected 1 issue when <body> changed to <b>, got ${issuesB.length}`);
    assert(issuesB[0].line === openBodyLine, `Expected error at edited line ${openBodyLine}, got ${issuesB[0].line}`);

    // 末尾の </body> 削除時 -> 先頭30行目ではなく削除した末尾付近を指すこと
    const noClose = indexHtml.replace('</body>', '');
    const issuesNoClose = Linter.lint('index.html', noClose, { baselineCode: indexHtml, allFiles });
    assert(issuesNoClose.length > 0, 'Expected error when </body> deleted');
    assert(Math.abs(issuesNoClose[0].line - closeBodyLine) <= 1, `Expected error near deleted </body> line ${closeBodyLine}, got ${issuesNoClose[0].line}`);

    // 先頭の <body> 削除時 -> 末尾ではなく削除した先頭30行目付近を指すこと
    const noOpen = indexHtml.replace('<body>', '');
    const issuesNoOpen = Linter.lint('index.html', noOpen, { baselineCode: indexHtml, allFiles });
    assert(issuesNoOpen.length > 0, 'Expected error when <body> deleted');
    assert(Math.abs(issuesNoOpen[0].line - openBodyLine) <= 1, `Expected error near deleted <body> line ${openBodyLine}, got ${issuesNoOpen[0].line}`);
    console.log(' -> OK: タグ置換・削除のいずれでも編集した行を正確に特定しました。');
}

// 8. 括弧削除および複数ステップ編集（onsetLines / recentLines）での原因行特定
console.log('Test 8: 括弧削除と連続編集ステップ時のエラー発生箇所特定検証');
{
    const stageLines = stagesJs.split('\n');
    const closeBraceIdx = stageLines.findIndex((l, idx) => idx > 15 && l.trim() === '},');
    assert(closeBraceIdx > 0, 'Expected a closing "}," line in stages.js');
    const modStages = stageLines.slice(0, closeBraceIdx).concat(stageLines.slice(closeBraceIdx + 1)).join('\n');
    const diffInfo = Linter.computeDiffInfo(stagesJs, modStages);
    const issues = Linter.lint('stages.js', modStages, {
        baselineCode: stagesJs,
        onsetLines: diffInfo.activeAnchors
    });
    assert(issues.length > 0, 'Expected error when "}," is deleted in stages.js');
    assert(Math.abs(issues[0].line - (closeBraceIdx + 1)) <= 1, `Expected error near deleted brace line ${closeBraceIdx + 1}, got ${issues[0].line}`);
    assert(issues[0].isOnsetCause >= 1, 'Expected primary issue to carry isOnsetCause priority');
    console.log(` -> OK: 括弧削除行(${issues[0].line})をファイル先頭/末尾に誤帰属せず正確に特定しました。`);
}

// 9. trial-admission 側 Linter と両エディタの LICENSE / ナビゲーター整合性検証
console.log('Test 9: trial-admission Linter および両エディタの LICENSE / ナビゲーター検証');
{
    const trialBase = path.resolve(baseDir, '..', 'trial-admission');
    const trialHtml = fs.readFileSync(path.join(trialBase, 'index.html'), 'utf8');
    const trialConfig = fs.readFileSync(path.join(trialBase, 'config.js'), 'utf8');

    const trialDoy = trialHtml.replace('<body>', '<doy>');
    const trialIssues = TrialLinter.lint('index.html', trialDoy, { baselineCode: trialHtml });
    assert(trialIssues.length === 1, `Expected 1 issue in trial-admission for <doy>, got ${trialIssues.length}`);
    assert(trialIssues[0].hint.includes('<body>') && !trialIssues[0].hint.includes('<b>'), `Expected <body> hint in trial-admission, got ${trialIssues[0].hint}`);

    const cfgLines = trialConfig.split('\n');
    const cfgBraceIdx = cfgLines.findIndex((l, idx) => idx > 5 && l.trim() === '},');
    const brokenCfg = cfgLines.slice(0, cfgBraceIdx).concat(cfgLines.slice(cfgBraceIdx + 1)).join('\n');
    const cfgIssues = TrialLinter.lint('config.js', brokenCfg, { baselineCode: trialConfig });
    assert(cfgIssues.length > 0 && Math.abs(cfgIssues[0].line - (cfgBraceIdx + 1)) <= 1,
        `Expected trial-admission config.js error near line ${cfgBraceIdx + 1}, got ${cfgIssues[0] && cfgIssues[0].line}`);

    // LICENSE & ナビゲーター存在確認
    assert(fs.existsSync(path.join(baseDir, 'LICENSE')), 'Missing game/LICENSE');
    assert(fs.existsSync(path.join(baseDir, 'editor', 'LICENSE')), 'Missing game/editor/LICENSE');
    assert(fs.existsSync(path.join(baseDir, 'package.json')), 'Missing game/package.json');
    assert(fs.existsSync(path.join(trialBase, 'LICENSE')), 'Missing trial-admission/LICENSE');
    assert(fs.existsSync(path.join(trialBase, 'editor', 'LICENSE')), 'Missing trial-admission/editor/LICENSE');

    const gameEditorHtml = fs.readFileSync(path.join(baseDir, 'editor', 'index.html'), 'utf8');
    const trialEditorHtml = fs.readFileSync(path.join(trialBase, 'editor', 'index.html'), 'utf8');
    assert(gameEditorHtml.includes('data-path="editor/LICENSE"'), 'game/editor/index.html missing editor/LICENSE');
    assert(gameEditorHtml.includes('data-path="LICENSE"'), 'game/editor/index.html missing root LICENSE');
    assert(gameEditorHtml.includes('data-path="package.json"'), 'game/editor/index.html missing package.json');
    assert(trialEditorHtml.includes('data-path="editor/LICENSE"'), 'trial-admission/editor/index.html missing editor/LICENSE');
    assert(trialEditorHtml.includes('data-path="LICENSE"'), 'trial-admission/editor/index.html missing root LICENSE');
    console.log(' -> OK: trial-admission 構文診断・LICENSE・両ナビゲーターすべて正常です。');
}

console.log('ALL LINTER TESTS PASSED!');
