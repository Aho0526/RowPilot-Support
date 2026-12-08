// ==========================================
// ハコゲーム - share-codec.js
// ステージ共有用コーデック。ステージ(最大3件)を不透明な文字列トークンへ変換する。
// トークンは URL のフラグメントに置くため、サーバーを必要としない。
//
// トークン構造 (base64url)
//   [1バイト: ソルト][スクランブル済みペイロード]
//   ペイロードはソルトから作る疑似乱数列と XOR され、規則性が見えない文字列になる。
//
// ペイロード構造 (ビット列、MSB先頭)
//   version(4) count-1(2)
//   ステージごと:
//     セル 25 x (禁止1bit + ギミック5bit) / solution 25bit / startRow 3 / goalRow 3 / hasCeiling 1
//     maxBlocks 5 / targetBlocks 5 / hasTitle 1 / [titleLen 5 + 16bit x titleLen]
//   バイト境界までパディング後、16bit チェックサム
// ==========================================
(function (root) {
    'use strict';

    var VERSION = 1;
    var VERSION_V2 = 2;
    var COLS = 5;
    var ROWS = 5;
    var MAX_STAGES = 3;
    var MAX_TITLE = 16;
    var MAX_TOKEN_LENGTH = 1024;
    var SHARED_ID_BASE = 9001;
    var DIRS = ['up', 'right', 'down', 'left'];
    var LASER_SIDES = ['top', 'right', 'bottom', 'left'];
    var DIR_ICON = { up: '↑', right: '→', down: '↓', left: '←' };

    // ギミック値: 0 なし / 1 紫枠のみ / 2-5 dash / 6-9 step(1) / 10-13 dash+紫枠 / 14-17 step(1)+紫枠
    // V2拡張値: 18 switch / 19 switch+紫枠 / 20 step(>=2) / 21 step(>=2)+紫枠
    // 禁止マスは別ビットで持つ。禁止とギミックは同じマスに共存できる
    function cellCodeOf(kind, dir, purple) {
        var d = DIRS.indexOf(dir);
        if (d < 0) return -1;
        var base = kind === 'dash' ? 2 : 6;
        return base + d + (purple ? 8 : 0);
    }

    function describeCell(code) {
        if (code === 0) return { kind: 'empty' };
        if (code === 1) return { kind: 'purple' };
        if (code >= 2 && code <= 17) {
            var purple = code >= 10;
            var c = purple ? code - 8 : code;
            var kind = c < 6 ? 'dash' : 'step';
            var dir = DIRS[(c - 2) % 4];
            return { kind: kind, dir: dir, purple: purple };
        }
        if (code === 18 || code === 19) {
            return { kind: 'switch', purple: code === 19 };
        }
        if (code === 20 || code === 21) {
            return { kind: 'step', customSteps: true, purple: code === 21 };
        }
        return null;
    }

    // MARK: - ビット入出力
    function BitWriter() {
        this.bits = [];
    }
    BitWriter.prototype.write = function (value, n) {
        for (var i = n - 1; i >= 0; i--) this.bits.push((value >> i) & 1);
    };
    BitWriter.prototype.align = function () {
        while (this.bits.length % 8 !== 0) this.bits.push(0);
    };
    BitWriter.prototype.toBytes = function () {
        this.align();
        var out = [];
        for (var i = 0; i < this.bits.length; i += 8) {
            var b = 0;
            for (var j = 0; j < 8; j++) b = (b << 1) | this.bits[i + j];
            out.push(b);
        }
        return out;
    };

    function BitReader(bytes) {
        this.bytes = bytes;
        this.pos = 0;
    }
    BitReader.prototype.read = function (n) {
        var v = 0;
        for (var i = 0; i < n; i++) {
            var byteIdx = this.pos >> 3;
            if (byteIdx >= this.bytes.length) throw new Error('データが途中で終わっています');
            var bit = (this.bytes[byteIdx] >> (7 - (this.pos & 7))) & 1;
            v = (v << 1) | bit;
            this.pos++;
        }
        return v;
    };
    BitReader.prototype.align = function () {
        this.pos = (this.pos + 7) & ~7;
    };

    // MARK: - スクランブル・チェックサム
    function keystream(salt, length) {
        var s = (Math.imul(salt + 1, 2654435761) ^ 0x9E3779B9) >>> 0;
        if (s === 0) s = 0x1234567;
        var out = new Array(length);
        for (var i = 0; i < length + 8; i++) {
            s ^= s << 13; s >>>= 0;
            s ^= s >>> 17;
            s ^= s << 5; s >>>= 0;
            if (i >= 8) out[i - 8] = (s >>> 8) & 255;
        }
        return out;
    }

    function checksum16(bytes, len) {
        var h = 0x811C9DC5;
        for (var i = 0; i < len; i++) {
            h ^= bytes[i];
            h = Math.imul(h, 16777619) >>> 0;
        }
        return (h ^ (h >>> 16)) & 0xFFFF;
    }

    // MARK: - base64url
    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

    function toBase64Url(bytes) {
        var out = '';
        for (var i = 0; i < bytes.length; i += 3) {
            var b0 = bytes[i];
            var b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
            var b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
            out += B64[b0 >> 2];
            out += B64[((b0 & 3) << 4) | (b1 >> 4)];
            if (i + 1 < bytes.length) out += B64[((b1 & 15) << 2) | (b2 >> 6)];
            if (i + 2 < bytes.length) out += B64[b2 & 63];
        }
        return out;
    }

    function fromBase64Url(str) {
        if (!/^[A-Za-z0-9_-]+$/.test(str) || str.length % 4 === 1) return null;
        var out = [];
        var buf = 0;
        var bits = 0;
        for (var i = 0; i < str.length; i++) {
            buf = (buf << 6) | B64.indexOf(str[i]);
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.push((buf >> bits) & 255);
                buf &= (1 << bits) - 1;
            }
        }
        return out;
    }

    // MARK: - ステージ検証・正規化
    function inRange(n, lo, hi) {
        return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= lo && n <= hi;
    }

    function sanitizeTitle(raw) {
        if (typeof raw !== 'string') return '';
        // 制御文字と HTML で意味を持つ文字を除去する
        return raw.replace(/[\u0000-\u001F\u007F<>&"'`\\]/g, '').trim().slice(0, MAX_TITLE);
    }

    function stageNeedsV2(st) {
        if (!st || typeof st !== 'object') return false;
        var hasV2Gimmick = (st.gimmicks || []).some(function (g) {
            if (!g) return false;
            if (g.type === 'switch') return true;
            if (g.type === 'step' && g.steps !== undefined && g.steps !== 1) return true;
            return false;
        });
        var hasLasers = Array.isArray(st.lasers) && st.lasers.length > 0;
        return hasV2Gimmick || hasLasers;
    }

    function stageToCells(st, index, allowV2) {
        var label = 'ステージ' + (index + 1);
        var cells = [];
        for (var n = 0; n < COLS * ROWS; n++) cells.push({ forbidden: 0, code: 0, extra: null });
        var used = {};
        function put(col, row, code, what, extra) {
            if (!inRange(col, 0, COLS - 1) || !inRange(row, 0, ROWS - 1)) {
                throw new Error(label + ': ' + what + 'の位置が盤面の範囲外です');
            }
            var k = row * COLS + col;
            if (used[k]) throw new Error(label + ': 同じマスに複数のギミックがあります');
            used[k] = true;
            cells[k].code = code;
            cells[k].extra = extra || null;
        }
        (st.forbidden || []).forEach(function (f) {
            if (!inRange(f.col, 0, COLS - 1) || !inRange(f.row, 0, ROWS - 1)) {
                throw new Error(label + ': 禁止マスの位置が盤面の範囲外です');
            }
            cells[f.row * COLS + f.col].forbidden = 1;
        });
        (st.gimmicks || []).forEach(function (g) {
            if (g.type === undefined || g.type === null) {
                // 種別なしは紫枠のみのマス
                if (!g.purpleBorder) throw new Error(label + ': 種別のないギミックは紫枠のみ共有できます');
                put(g.col, g.row, 1, '紫枠');
                return;
            }
            if (g.type === 'switch') {
                if (!allowV2) throw new Error(label + ': スイッチギミックにはV2形式が必要です');
                var moveType = g.moveType === 'dash' ? 'dash' : 'step';
                var steps = g.steps !== undefined ? Number(g.steps) : undefined;
                if (steps !== undefined && !inRange(steps, 1, 15)) {
                    throw new Error(label + ': スイッチの steps は 1 から 15 の整数にしてください');
                }
                if (Array.isArray(g.dirs) && g.dirs.length > 0) {
                    if (g.dirs.length < 2 || g.dirs.length > 4) throw new Error(label + ': スイッチの dirs は 2 から 4 個にしてください');
                    var dirIndices = g.dirs.map(function (d) {
                        var idx = DIRS.indexOf(d);
                        if (idx < 0) throw new Error(label + ': スイッチの向きが不正です');
                        return idx;
                    });
                    put(g.col, g.row, g.purpleBorder ? 19 : 18, 'スイッチ', {
                        moveType: moveType,
                        steps: steps,
                        usesDirsArray: true,
                        dirIndices: dirIndices
                    });
                    return;
                }
                var baseDirIdx = DIRS.indexOf(g.dir);
                if (baseDirIdx < 0) throw new Error(label + ': スイッチの向きが不正です');
                var swCount = g.switchCount !== undefined ? Number(g.switchCount) : 2;
                if (!inRange(swCount, 2, 4)) throw new Error(label + ': switchCount は 2 から 4 の整数にしてください');
                put(g.col, g.row, g.purpleBorder ? 19 : 18, 'スイッチ', {
                    moveType: moveType,
                    steps: steps,
                    usesDirsArray: false,
                    dirIndex: baseDirIdx,
                    switchCount: swCount
                });
                return;
            }
            if (g.type !== 'dash' && g.type !== 'step') {
                throw new Error(label + ': 共有できないギミック種別 ' + g.type + ' があります');
            }
            if (g.type === 'step' && g.steps !== undefined && g.steps !== 1) {
                if (!allowV2 || !inRange(g.steps, 2, 15)) {
                    throw new Error(label + ': step の steps は 1 から 15 の整数にしてください');
                }
                var stepDirIdx = DIRS.indexOf(g.dir);
                if (stepDirIdx < 0) throw new Error(label + ': ギミックの向きが不正です');
                put(g.col, g.row, g.purpleBorder ? 21 : 20, 'ギミック', {
                    dirIndex: stepDirIdx,
                    steps: g.steps
                });
                return;
            }
            var code = cellCodeOf(g.type, g.dir, !!g.purpleBorder);
            if (code < 0) throw new Error(label + ': ギミックの向きが不正です');
            put(g.col, g.row, code, 'ギミック');
        });
        return cells;
    }

    function stageToSolutionMask(st, index) {
        var mask = new Array(COLS * ROWS).fill(0);
        (st.solution || []).forEach(function (s) {
            if (!inRange(s.col, 0, COLS - 1) || !inRange(s.row, 0, ROWS - 1)) {
                throw new Error('ステージ' + (index + 1) + ': solution の位置が範囲外です');
            }
            mask[s.row * COLS + s.col] = 1;
        });
        return mask;
    }

    // options.includeTitles が true の場合のみステージ名をトークンへ含める
    function encode(stages, options) {
        options = options || {};
        try {
            if (!Array.isArray(stages) || stages.length === 0) throw new Error('共有するステージがありません');
            if (stages.length > MAX_STAGES) throw new Error('共有できるのは最大 ' + MAX_STAGES + ' ステージまでです');

            var useV2 = stages.some(stageNeedsV2);
            var w = new BitWriter();
            w.write(useV2 ? VERSION_V2 : VERSION, 4);
            w.write(stages.length - 1, 2);

            stages.forEach(function (st, i) {
                var label = 'ステージ' + (i + 1);
                if (!st || typeof st !== 'object') throw new Error(label + ': データが不正です');
                if (!inRange(st.startRow, 0, ROWS - 1) || !inRange(st.goalRow, 0, ROWS - 1)) {
                    throw new Error(label + ': startRow / goalRow は 0 から 4 の整数にしてください');
                }
                var maxBlocks = st.maxBlocks;
                var targetBlocks = st.targetBlocks !== undefined ? st.targetBlocks : (st.solution ? st.solution.length : maxBlocks);
                if (!inRange(maxBlocks, 0, 25) || !inRange(targetBlocks, 0, 25)) {
                    throw new Error(label + ': maxBlocks / targetBlocks は 0 から 25 の整数にしてください');
                }
                var cells = stageToCells(st, i, useV2);
                var mask = stageToSolutionMask(st, i);

                cells.forEach(function (c) { w.write(c.forbidden, 1); w.write(c.code, 5); });
                if (useV2) {
                    cells.forEach(function (c) {
                        if (c.code === 18 || c.code === 19) {
                            var ex = c.extra;
                            w.write(ex.moveType === 'dash' ? 1 : 0, 1);
                            if (ex.steps !== undefined && ex.steps !== 1) {
                                w.write(1, 1);
                                w.write(ex.steps, 4);
                            } else {
                                w.write(0, 1);
                            }
                            if (ex.usesDirsArray) {
                                w.write(1, 1);
                                w.write(ex.dirIndices.length - 1, 3);
                                ex.dirIndices.forEach(function (di) { w.write(di, 2); });
                            } else {
                                w.write(0, 1);
                                w.write(ex.dirIndex, 2);
                                w.write(ex.switchCount - 1, 3);
                            }
                        } else if (c.code === 20 || c.code === 21) {
                            w.write(c.extra.dirIndex, 2);
                            w.write(c.extra.steps, 4);
                        }
                    });
                }
                mask.forEach(function (m) { w.write(m, 1); });
                w.write(st.startRow, 3);
                w.write(st.goalRow, 3);
                w.write(st.hasCeiling ? 1 : 0, 1);
                w.write(maxBlocks, 5);
                w.write(targetBlocks, 5);

                var title = options.includeTitles ? sanitizeTitle(st.title) : '';
                if (title.length > 0) {
                    w.write(1, 1);
                    w.write(title.length, 5);
                    for (var k = 0; k < title.length; k++) w.write(title.charCodeAt(k), 16);
                } else {
                    w.write(0, 1);
                }

                if (useV2) {
                    var lasers = Array.isArray(st.lasers) ? st.lasers : [];
                    if (lasers.length > 0) {
                        if (lasers.length > 100) throw new Error(label + ': レーザー数が上限を超えています');
                        w.write(1, 1);
                        w.write(lasers.length, 7);
                        lasers.forEach(function (l) {
                            if (!l || !inRange(l.col, 0, COLS - 1) || !inRange(l.row, 0, ROWS - 1)) {
                                throw new Error(label + ': レーザーの位置が盤面の範囲外です');
                            }
                            var sideIdx = LASER_SIDES.indexOf(l.side);
                            if (sideIdx < 0) throw new Error(label + ': レーザーの向きが不正です');
                            w.write(l.row * COLS + l.col, 5);
                            w.write(sideIdx, 2);
                        });
                    } else {
                        w.write(0, 1);
                    }
                }
            });

            var body = w.toBytes();
            var sum = checksum16(body, body.length);
            var plain = body.concat([(sum >> 8) & 255, sum & 255]);

            var salt = Math.floor(Math.random() * 256);
            var ks = keystream(salt, plain.length);
            var scrambled = plain.map(function (b, i) { return b ^ ks[i]; });
            var token = toBase64Url([salt].concat(scrambled));
            if (token.length > MAX_TOKEN_LENGTH) throw new Error('生成された共有コードが長すぎます');
            return { ok: true, token: token };
        } catch (e) {
            return { ok: false, error: e.message || String(e) };
        }
    }

    function buildLegends(stage) {
        var hasForbidden = stage.forbidden.length > 0;
        var dash = stage.gimmicks.filter(function (g) { return g.type === 'dash'; });
        var step = stage.gimmicks.filter(function (g) { return g.type === 'step'; });
        var hasPurple = stage.gimmicks.some(function (g) { return g.purpleBorder; });
        var hasSwitch = stage.gimmicks.some(function (g) { return g.type === 'switch'; });
        var hasLaser = Array.isArray(stage.lasers) && stage.lasers.length > 0;
        var legends = [];
        if (hasForbidden) legends.push({ icon: '／', type: 'forbidden', text: '赤の斜線：配置不可' });
        if (dash.length) legends.push({ icon: '→', type: 'dash', text: '青矢印：矢印方向に端まで移動' });
        if (step.length) legends.push({ icon: '→', type: 'step', text: '緑矢印：矢印方向に1マス移動' });
        if (hasPurple) legends.push({ icon: '', type: 'purple', text: '紫枠：必ずブロックを設置' });
        if (hasSwitch) legends.push({ icon: '↻', type: 'switch', text: '黄枠：通過で順に向き変更・最終方向で固定' });
        if (hasLaser) legends.push({ icon: '―', type: 'laser', text: 'レーザー：スタートで発射（ブロックで遮断可能）' });
        return legends;
    }

    function decode(token) {
        try {
            if (typeof token !== 'string') throw new Error('共有コードがありません');
            token = token.trim();
            if (token.length < 8 || token.length > MAX_TOKEN_LENGTH) throw new Error('共有コードの長さが正しくありません');
            var raw = fromBase64Url(token);
            if (!raw || raw.length < 5) throw new Error('共有コードの形式が正しくありません');

            var salt = raw[0];
            var scrambled = raw.slice(1);
            var ks = keystream(salt, scrambled.length);
            var plain = scrambled.map(function (b, i) { return b ^ ks[i]; });

            var r = new BitReader(plain);
            var version = r.read(4);
            if (version !== VERSION && version !== VERSION_V2) throw new Error('未対応のバージョンです');
            var isV2 = version === VERSION_V2;
            var count = r.read(2) + 1;
            if (count > MAX_STAGES) throw new Error('ステージ数が不正です');

            var stages = [];
            for (var i = 0; i < count; i++) {
                var cells = [];
                for (var c = 0; c < COLS * ROWS; c++) {
                    var fb = r.read(1);
                    var rawCode = r.read(5);
                    if (!isV2 && rawCode >= 18) throw new Error('不正なセル値が含まれています');
                    var desc = describeCell(rawCode);
                    if (!desc) throw new Error('不正なセル値が含まれています');
                    desc.forbidden = fb === 1;
                    desc.code = rawCode;
                    cells.push(desc);
                }
                if (isV2) {
                    for (var c2 = 0; c2 < cells.length; c2++) {
                        var cd = cells[c2];
                        if (cd.code === 18 || cd.code === 19) {
                            cd.moveType = r.read(1) === 1 ? 'dash' : 'step';
                            if (r.read(1) === 1) {
                                cd.steps = r.read(4);
                                if (cd.steps < 1 || cd.steps > 15) throw new Error('不正なステップ数です');
                            }
                            if (r.read(1) === 1) {
                                var dirLen = r.read(3) + 1;
                                if (dirLen < 2 || dirLen > 4) throw new Error('スイッチの方向数が不正です');
                                cd.dirs = [];
                                for (var di = 0; di < dirLen; di++) cd.dirs.push(DIRS[r.read(2)]);
                            } else {
                                cd.dir = DIRS[r.read(2)];
                                cd.switchCount = r.read(3) + 1;
                                if (cd.switchCount < 2 || cd.switchCount > 4) throw new Error('スイッチの方向数が不正です');
                            }
                        } else if (cd.code === 20 || cd.code === 21) {
                            cd.dir = DIRS[r.read(2)];
                            cd.steps = r.read(4);
                            if (cd.steps < 1 || cd.steps > 15) throw new Error('不正なステップ数です');
                        }
                    }
                }
                var mask = [];
                for (var m = 0; m < COLS * ROWS; m++) mask.push(r.read(1));
                var startRow = r.read(3);
                var goalRow = r.read(3);
                if (startRow > ROWS - 1 || goalRow > ROWS - 1) throw new Error('スタートまたはゴールの位置が不正です');
                var hasCeiling = r.read(1) === 1;
                var maxBlocks = r.read(5);
                var targetBlocks = r.read(5);
                if (maxBlocks > 25 || targetBlocks > 25) throw new Error('ブロック数が不正です');

                var title = '';
                if (r.read(1) === 1) {
                    var len = r.read(5);
                    if (len > MAX_TITLE) throw new Error('タイトルが長すぎます');
                    var chars = [];
                    for (var t = 0; t < len; t++) chars.push(String.fromCharCode(r.read(16)));
                    title = sanitizeTitle(chars.join(''));
                }

                var lasers = [];
                if (isV2 && r.read(1) === 1) {
                    var laserCount = r.read(7);
                    if (laserCount < 1 || laserCount > 100) throw new Error('レーザー数が不正です');
                    for (var li = 0; li < laserCount; li++) {
                        var cellIdx = r.read(5);
                        var sideIdx = r.read(2);
                        if (cellIdx >= COLS * ROWS || sideIdx >= LASER_SIDES.length) {
                            throw new Error('レーザーデータが不正です');
                        }
                        lasers.push({
                            col: cellIdx % COLS,
                            row: Math.floor(cellIdx / COLS),
                            side: LASER_SIDES[sideIdx]
                        });
                    }
                }

                var forbidden = [];
                var gimmicks = [];
                var solution = [];
                for (var idx = 0; idx < cells.length; idx++) {
                    var col = idx % COLS;
                    var row = Math.floor(idx / COLS);
                    var cell = cells[idx];
                    if (cell.forbidden) forbidden.push({ col: col, row: row });
                    if (cell.kind === 'purple') {
                        gimmicks.push({ col: col, row: row, purpleBorder: true });
                    } else if (cell.kind === 'dash') {
                        gimmicks.push({ col: col, row: row, type: 'dash', dir: cell.dir, purpleBorder: cell.purple });
                    } else if (cell.kind === 'step') {
                        gimmicks.push({ col: col, row: row, type: 'step', dir: cell.dir, steps: cell.steps || 1, purpleBorder: cell.purple });
                    } else if (cell.kind === 'switch') {
                        var swObj = { col: col, row: row, type: 'switch' };
                        if (Array.isArray(cell.dirs)) {
                            swObj.dirs = cell.dirs;
                        } else {
                            swObj.dir = cell.dir;
                            swObj.switchCount = cell.switchCount;
                        }
                        swObj.moveType = cell.moveType;
                        if (cell.steps !== undefined) swObj.steps = cell.steps;
                        if (cell.purple) swObj.purpleBorder = true;
                        gimmicks.push(swObj);
                    }
                    if (mask[idx]) solution.push({ col: col, row: row });
                }

                var stage = {
                    id: SHARED_ID_BASE + i,
                    title: title || ('共有ステージ ' + (i + 1)),
                    subtitle: '共有されたステージ',
                    maxBlocks: maxBlocks,
                    targetBlocks: targetBlocks,
                    startRow: startRow,
                    goalRow: goalRow,
                    hasCeiling: hasCeiling,
                    forbidden: forbidden,
                    gimmicks: gimmicks,
                    solution: solution,
                    legends: []
                };
                if (lasers.length > 0) {
                    stage.lasers = lasers;
                }
                stage.legends = buildLegends(stage);
                stages.push(stage);
            }

            r.align();
            var bodyLen = r.pos >> 3;
            var stored = r.read(16);
            if (stored !== checksum16(plain, bodyLen)) throw new Error('共有コードが壊れています');
            return { ok: true, stages: stages };
        } catch (e) {
            return { ok: false, error: e.message || String(e) };
        }
    }

    // location.hash などから共有トークンを取り出す。無ければ null
    function tokenFromHash(hash) {
        if (typeof hash !== 'string') return null;
        var t = hash.replace(/^#\/?/, '');
        return t.length > 0 ? t : null;
    }

    function buildUrl(token, baseUrl) {
        var base = (baseUrl || '').split('#')[0].split('?')[0];
        return base + '#' + token;
    }

    root.ShareCodec = {
        MAX_STAGES: MAX_STAGES,
        MAX_TITLE: MAX_TITLE,
        encode: encode,
        decode: decode,
        tokenFromHash: tokenFromHash,
        buildUrl: buildUrl
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = root.ShareCodec;
    }
})(typeof window !== 'undefined' ? window : globalThis);
