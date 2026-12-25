/**
 * linter.js - リアルタイム構文診断エンジン
 * 初心者がつまずきやすい全角記号の混入や構文エラー、ドット絵データの形式不備などを
 * 外部ライブラリ非依存で即座に検出し、わかりやすい日本語で修正ヒントを提示します。
 */

(function (global) {
    'use strict';

    // 全角記号マップ（※日本語カタカナの長音「ー」は通常の日本語文字なので含めない）
    const FULLWIDTH_CHARS = {
        '\u3000': { name: '全角スペース', fix: '半角スペース' },
        '：': { name: '全角コロン', fix: '半角コロン「 : 」' },
        '，': { name: '全角カンマ', fix: '半角カンマ「 , 」' },
        '、': { name: '読点（、）', fix: '半角カンマ「 , 」' },
        '。': { name: '句点（。）', fix: '半角ピリオド「 . 」またはカンマ「 , 」' },
        '；': { name: '全角セミコロン', fix: '半角セミコロン「 ; 」' },
        '”': { name: '全角ダブルクォート', fix: '半角の「 " 」' },
        '“': { name: '全角ダブルクォート', fix: '半角の「 " 」' },
        '’': { name: '全角シングルクォート', fix: '半角の「 \' 」' },
        '‘': { name: '全角シングルクォート', fix: '半角の「 \' 」' },
        '｛': { name: '全角の波括弧', fix: '半角の「 { 」' },
        '｝': { name: '全角の波括弧', fix: '半角の「 } 」' },
        '［': { name: '全角の角括弧', fix: '半角の「 [ 」' },
        '］': { name: '全角の角括弧', fix: '半角の「 ] 」' },
        '（': { name: '全角の丸括弧', fix: '半角の「 ( 」' },
        '）': { name: '全角の丸括弧', fix: '半角の「 ) 」' },
        '＝': { name: '全角イコール', fix: '半角イコール「 = 」' },
        '＋': { name: '全角プラス', fix: '半角プラス「 + 」' },
        '－': { name: '全角マイナス', fix: '半角マイナス「 - 」' }, // \uFF0D
        '＊': { name: '全角アスタリスク', fix: '半角の「 * 」' },
        '／': { name: '全角スラッシュ', fix: '半角の「 / 」' },
        '＃': { name: '全角シャープ', fix: '半角の「 # 」' },
        '！': { name: '全角エクスクラメーション', fix: '半角の「 ! 」' },
        '？': { name: '全角クエスチョン', fix: '半角の「 ? 」' },
        '＜': { name: '全角の山括弧', fix: '半角の「 < 」' },
        '＞': { name: '全角の山括弧', fix: '半角の「 > 」' }
    };

    // config.js の既知スキーマ（タイポ検知用・実ファイル config.js と完全同期）
    const KNOWN_CONFIG_SCHEMA = {
        game: ['maxWaves', 'difficulty'],
        player: ['speed', 'color', 'lives', 'maxBullets', 'fireInterval', 'muzzle'],
        bullet: ['speed', 'color', 'width', 'height'],
        enemy: ['rows', 'cols', 'speed', 'dropAmount', 'shootInterval', 'bulletSpeed', 'colors', 'scores', 'hardHpBoost'],
        bunker: ['enabled', 'count', 'color', 'regenerateEachWave', 'passThroughPlayer'],
        ufo: ['enabled', 'speed', 'bonusScore', 'score', 'interval', 'color'],
        sprites: ['player', 'squid', 'crab', 'octopus', 'ufo'],
        display: ['background', 'sound', 'canvasWidth', 'canvasHeight', 'scale']
    };

    const KNOWN_TOP_SECTIONS = Object.keys(KNOWN_CONFIG_SCHEMA);

    // HTMLの閉じタグ不要要素（void elements）
    const VOID_HTML_TAGS = new Set([
        'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
        'link', 'meta', 'param', 'source', 'track', 'wbr'
    ]);

    // 既知のHTMLタグ一覧（タグ名タイポ検知用）
    const KNOWN_HTML_TAGS = new Set([
        'html', 'head', 'body', 'title', 'meta', 'link', 'style', 'script', 'noscript', 'base',
        'header', 'footer', 'main', 'nav', 'section', 'article', 'aside', 'div', 'span', 'p',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hgroup', 'search', 'address', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
        'a', 'button', 'input', 'select', 'option', 'optgroup', 'textarea', 'label', 'form', 'fieldset', 'legend',
        'datalist', 'output', 'progress', 'meter',
        'canvas', 'img', 'picture', 'source', 'audio', 'video', 'track', 'iframe', 'embed', 'object', 'param',
        'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
        'br', 'hr', 'pre', 'code', 'kbd', 'samp', 'var', 'blockquote', 'q', 'cite', 'abbr', 'dfn', 'time', 'data',
        'strong', 'em', 'b', 'i', 'u', 's', 'small', 'sub', 'sup', 'mark', 'ins', 'del', 'ruby', 'rt', 'rp', 'bdi', 'bdo',
        'figure', 'figcaption', 'details', 'summary', 'dialog', 'template', 'slot', 'wbr', 'area', 'map',
        // SVG関連
        'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan',
        'defs', 'use', 'symbol', 'clippath', 'clipPath', 'mask', 'pattern', 'lineargradient', 'linearGradient',
        'radialgradient', 'radialGradient', 'stop', 'filter', 'feblend', 'feBlend', 'fecolormatrix', 'feColorMatrix',
        'fegaussianblur', 'feGaussianBlur', 'femerge', 'feMerge', 'femergenode', 'feMergeNode', 'feoffset', 'feOffset'
    ]);

    // 学習・Web開発で頻出する主要HTMLタグ（同距離候補のタイブレーク優先用）
    const COMMON_HTML_TAGS = new Set([
        'html', 'head', 'body', 'title', 'meta', 'link', 'style', 'script',
        'header', 'footer', 'main', 'nav', 'section', 'article', 'aside', 'div', 'span', 'p',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li',
        'a', 'button', 'input', 'select', 'option', 'textarea', 'label', 'form',
        'canvas', 'img', 'audio', 'video', 'iframe',
        'table', 'thead', 'tbody', 'tr', 'th', 'td',
        'br', 'hr', 'pre', 'code', 'strong', 'em', 'svg', 'path', 'g'
    ]);

    // よくあるHTML属性のスペルミスマップ
    const HTML_ATTR_TYPOS = {
        'calss': 'class', 'clas': 'class', 'classs': 'class', 'clss': 'class',
        'hrf': 'href', 'herf': 'href', 'hre': 'href',
        'scr': 'src', 'srcc': 'src', 'srs': 'src',
        'stlye': 'style', 'styel': 'style', 'syle': 'style',
        'tyep': 'type', 'tpye': 'type',
        'witdh': 'width', 'wdith': 'width', 'widht': 'width',
        'heigth': 'height', 'hieght': 'height', 'heigh': 'height',
        'tabindx': 'tabindex', 'tabinex': 'tabindex',
        'onclik': 'onclick', 'onlcick': 'onclick',
        'placholder': 'placeholder', 'placehoder': 'placeholder',
        'disabeld': 'disabled', 'diabled': 'disabled',
        'chcked': 'checked', 'checekd': 'checked'
    };

    // 既知の代表的CSSプロパティ一覧（タイポ検知用）
    const KNOWN_CSS_PROPERTIES = new Set([
        // 配置・レイアウト
        'position', 'top', 'right', 'bottom', 'left', 'inset', 'inset-block', 'inset-inline', 'z-index',
        'display', 'flex', 'flex-basis', 'flex-direction', 'flex-flow', 'flex-grow', 'flex-shrink', 'flex-wrap',
        'justify-content', 'align-items', 'align-content', 'align-self', 'justify-items', 'justify-self', 'gap', 'row-gap', 'column-gap', 'order',
        'grid', 'grid-area', 'grid-auto-columns', 'grid-auto-flow', 'grid-auto-rows', 'grid-column', 'grid-column-end', 'grid-column-gap', 'grid-column-start',
        'grid-row', 'grid-row-end', 'grid-row-gap', 'grid-row-start', 'grid-template', 'grid-template-areas', 'grid-template-columns', 'grid-template-rows',
        // コンテナクエリ
        'container', 'container-name', 'container-type',
        // ボックスモデル・サイズ
        'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height', 'aspect-ratio', 'box-sizing',
        'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-inline', 'margin-block',
        'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block',
        'overflow', 'overflow-x', 'overflow-y', 'overflow-wrap', 'overscroll-behavior', 'overscroll-behavior-x', 'overscroll-behavior-y', 'overscroll-behavior-inline', 'overscroll-behavior-block',
        'visibility', 'clip-path', 'float', 'clear',
        // 背景・境界線
        'background', 'background-color', 'background-image', 'background-position', 'background-position-x', 'background-position-y',
        'background-repeat', 'background-size', 'background-attachment', 'background-clip', 'background-origin',
        'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-inline', 'border-block',
        'border-width', 'border-style', 'border-color',
        'border-top-width', 'border-top-style', 'border-top-color',
        'border-right-width', 'border-right-style', 'border-right-color',
        'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
        'border-left-width', 'border-left-style', 'border-left-color',
        'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
        'border-collapse', 'border-spacing',
        'outline', 'outline-color', 'outline-style', 'outline-width', 'outline-offset',
        'box-shadow', 'box-decoration-break',
        // マスク
        'mask', 'mask-image', 'mask-size', 'mask-repeat', 'mask-position',
        // 文字・タイポグラフィ
        'color', 'font', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-variant-numeric', 'font-variant-caps', 'font-variant-east-asian', 'font-variant-ligatures', 'font-display',
        'font-feature-settings', 'font-variation-settings', 'font-synthesis',
        'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-align-last',
        'text-decoration', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style',
        'text-transform', 'text-indent', 'text-shadow', 'text-overflow', 'white-space', 'word-break',
        'text-wrap', 'text-wrap-mode', 'text-wrap-style', 'writing-mode', 'text-orientation', 'direction',
        // アニメーション・エフェクト・操作・スクロール
        'opacity', 'transform', 'transform-origin', 'transform-style', 'perspective', 'perspective-origin',
        'transition', 'transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay',
        'animation', 'animation-name', 'animation-duration', 'animation-timing-function', 'animation-delay', 'animation-iteration-count', 'animation-direction', 'animation-fill-mode', 'animation-play-state',
        'cursor', 'pointer-events', 'user-select', 'touch-action', 'resize', 'appearance',
        'filter', 'backdrop-filter', 'content', 'quotes', 'tab-size', 'caret-color', 'accent-color', 'color-scheme',
        'will-change', 'isolation', 'image-rendering', 'object-fit', 'object-position', 'contain', 'contain-intrinsic-size', 'contain-intrinsic-width', 'contain-intrinsic-height',
        'scroll-behavior', 'scrollbar-gutter', 'scrollbar-width', 'scrollbar-color',
        'scroll-snap-type', 'scroll-snap-align', 'scroll-snap-stop', 'scroll-margin', 'scroll-padding',
        'table-layout', 'vertical-align', 'list-style', 'list-style-type', 'list-style-position', 'list-style-image',
        'word-wrap', 'line-break', 'hyphens',
        // SVG
        'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'fill-opacity'
    ]);

    // 代表的CSSプロパティの有効キーワード値（値タイポ検知用: position: relativ 等を捕捉）
    const CSS_PROPERTY_VALUE_KEYWORDS = {
        'position': ['static', 'relative', 'absolute', 'fixed', 'sticky'],
        'display': [
            'block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid',
            'none', 'contents', 'table', 'table-row', 'table-cell', 'table-column', 'list-item', 'flow-root'
        ],
        'flex-direction': ['row', 'row-reverse', 'column', 'column-reverse'],
        'flex-wrap': ['nowrap', 'wrap', 'wrap-reverse'],
        'justify-content': [
            'flex-start', 'flex-end', 'center', 'space-between', 'space-around', 'space-evenly',
            'start', 'end', 'left', 'right', 'normal', 'stretch'
        ],
        'align-items': [
            'stretch', 'flex-start', 'flex-end', 'center', 'baseline', 'first', 'last',
            'start', 'end', 'self-start', 'self-end', 'normal'
        ],
        'align-content': [
            'stretch', 'flex-start', 'flex-end', 'center', 'space-between', 'space-around', 'space-evenly',
            'start', 'end', 'normal', 'baseline'
        ],
        'align-self': ['auto', 'stretch', 'flex-start', 'flex-end', 'center', 'baseline', 'start', 'end', 'self-start', 'self-end'],
        'box-sizing': ['content-box', 'border-box'],
        'overflow': ['visible', 'hidden', 'scroll', 'auto', 'clip'],
        'overflow-x': ['visible', 'hidden', 'scroll', 'auto', 'clip'],
        'overflow-y': ['visible', 'hidden', 'scroll', 'auto', 'clip'],
        'visibility': ['visible', 'hidden', 'collapse'],
        'text-align': ['left', 'right', 'center', 'justify', 'start', 'end'],
        'text-transform': ['none', 'capitalize', 'uppercase', 'lowercase', 'full-width'],
        'font-style': ['normal', 'italic', 'oblique'],
        'pointer-events': ['auto', 'none', 'visiblePainted', 'visibleFill', 'visibleStroke', 'visible', 'painted', 'fill', 'stroke', 'all'],
        'user-select': ['auto', 'none', 'text', 'all', 'contain'],
        'object-fit': ['fill', 'contain', 'cover', 'none', 'scale-down'],
        'white-space': ['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'],
        'word-break': ['normal', 'break-all', 'keep-all', 'break-word'],
        'cursor': [
            'auto', 'default', 'none', 'context-menu', 'help', 'pointer', 'progress', 'wait',
            'cell', 'crosshair', 'text', 'vertical-text', 'alias', 'copy', 'move', 'no-drop',
            'not-allowed', 'grab', 'grabbing', 'all-scroll', 'col-resize', 'row-resize',
            'n-resize', 'e-resize', 's-resize', 'w-resize', 'ne-resize', 'nw-resize', 'se-resize', 'sw-resize',
            'ew-resize', 'ns-resize', 'nesw-resize', 'nwse-resize', 'zoom-in', 'zoom-out'
        ],
        'image-rendering': ['auto', 'smooth', 'high-quality', 'crisp-edges', 'pixelated']
    };

    const CSS_GLOBAL_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);

    // 有効なCSS単位一覧（10pxx などの単位ミス検知用）
    const VALID_CSS_UNITS = new Set([
        'px', 'em', 'rem', '%', 'vh', 'vw', 'vmin', 'vmax', 'dvh', 'dvw', 'svh', 'svw', 'lvh', 'lvw',
        's', 'ms', 'deg', 'rad', 'grad', 'turn', 'fr', 'ch', 'ex', 'cap', 'ic', 'lh', 'rlh',
        'pt', 'pc', 'in', 'cm', 'mm', 'q', 'dpi', 'dpcm', 'dppx', 'x'
    ]);

    // 有効なCSS擬似クラス・擬似要素（:hovr などのミス検知用）
    const VALID_CSS_PSEUDOS = new Set([
        'hover', 'active', 'focus', 'focus-visible', 'focus-within', 'visited', 'link', 'target',
        'disabled', 'enabled', 'checked', 'indeterminate', 'placeholder-shown', 'default',
        'valid', 'invalid', 'in-range', 'out-of-range', 'required', 'optional', 'read-only', 'read-write',
        'first-child', 'last-child', 'only-child', 'first-of-type', 'last-of-type', 'only-of-type',
        'nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type',
        'empty', 'root', 'scope', 'not', 'is', 'where', 'has', 'lang', 'dir', 'fullscreen', 'modal',
        'before', 'after', 'first-letter', 'first-line', 'selection', 'placeholder', 'marker', 'backdrop',
        'webkit-scrollbar', 'webkit-scrollbar-thumb', 'webkit-scrollbar-track', 'webkit-scrollbar-corner'
    ]);

    // 代表的CSS色キーワード
    const VALID_CSS_COLOR_NAMES = new Set([
        'black', 'white', 'red', 'green', 'blue', 'yellow', 'cyan', 'magenta', 'aqua', 'fuchsia',
        'gray', 'grey', 'silver', 'maroon', 'olive', 'lime', 'teal', 'navy', 'purple', 'orange',
        'pink', 'brown', 'coral', 'crimson', 'darkblue', 'darkcyan', 'darkgray', 'darkgreen', 'darkmagenta',
        'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon', 'darkseagreen', 'darkslateblue',
        'darkslategray', 'darkturquoise', 'darkviolet', 'deeppink', 'deepskyblue', 'dimgray', 'dodgerblue',
        'firebrick', 'floralwhite', 'forestgreen', 'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'greenyellow',
        'honeydew', 'hotpink', 'indianred', 'indigo', 'ivory', 'khaki', 'lavender', 'lavenderblush', 'lawngreen',
        'lemonchiffon', 'lightblue', 'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray', 'lightgreen',
        'lightpink', 'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightsteelblue', 'lightyellow',
        'limegreen', 'linen', 'mediumaquamarine', 'mediumblue', 'mediumorchid', 'mediumpurple', 'mediumseagreen',
        'mediumslateblue', 'mediumspringgreen', 'mediumturquoise', 'mediumvioletred', 'midnightblue', 'mintcream',
        'mistyrose', 'moccasin', 'navajowhite', 'oldlace', 'olivedrab', 'orangered', 'orchid', 'palegoldenrod',
        'palegreen', 'paleturquoise', 'palevioletred', 'papayawhip', 'peachpuff', 'peru', 'plum', 'powderblue',
        'rebeccapurple', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell',
        'sienna', 'skyblue', 'slateblue', 'slategray', 'snow', 'springgreen', 'steelblue', 'tan', 'thistle',
        'tomato', 'turquoise', 'violet', 'wheat', 'whitesmoke', 'yellowgreen', 'transparent', 'currentcolor'
    ]);

    /**
     * Damerau-Levenshtein距離（隣接文字の入れ替わりも距離1として扱う高精度編集距離）
     */
    function damerauLevenshtein(a, b) {
        const lenA = a.length;
        const lenB = b.length;
        if (lenA === 0) return lenB;
        if (lenB === 0) return lenA;
        const dp = Array.from({ length: lenB + 1 }, () => new Int32Array(lenA + 1));
        for (let i = 0; i <= lenB; i++) dp[i][0] = i;
        for (let j = 0; j <= lenA; j++) dp[0][j] = j;

        for (let i = 1; i <= lenB; i++) {
            for (let j = 1; j <= lenA; j++) {
                const cost = b.charAt(i - 1) === a.charAt(j - 1) ? 0 : 1;
                let val = Math.min(
                    dp[i - 1][j] + 1,
                    dp[i][j - 1] + 1,
                    dp[i - 1][j - 1] + cost
                );
                if (i > 1 && j > 1 &&
                    b.charAt(i - 1) === a.charAt(j - 2) &&
                    b.charAt(i - 2) === a.charAt(j - 1)) {
                    val = Math.min(val, dp[i - 2][j - 2] + 1);
                }
                dp[i][j] = val;
            }
        }
        return dp[lenB][lenA];
    }

    function commonSubsequenceLen(a, b) {
        const m = a.length;
        const n = b.length;
        if (m === 0 || n === 0) return 0;
        const dp = new Int32Array(n + 1);
        for (let i = 1; i <= m; i++) {
            let prev = 0;
            for (let j = 1; j <= n; j++) {
                const temp = dp[j];
                if (a[i - 1] === b[j - 1]) {
                    dp[j] = prev + 1;
                } else if (dp[j - 1] > dp[j]) {
                    dp[j] = dp[j - 1];
                }
                prev = temp;
            }
        }
        return dp[n];
    }

    function findClosestInCollection(input, collection, maxDist, preferredSet) {
        if (!input || !collection) return null;
        const low = input.toLowerCase();
        const inLen = low.length;
        const allowedMax = maxDist !== undefined ? maxDist : 2;

        let bestMatch = null;
        let bestScore = Infinity;

        for (const item of collection) {
            if (!item || typeof item !== 'string') continue;
            const itemLow = item.toLowerCase().trim();
            if (!itemLow) continue;
            const candLen = itemLow.length;

            if (candLen === 1) {
                if (inLen > 2) continue;
                if (low[0] !== itemLow[0] && low[inLen - 1] !== itemLow[0]) continue;
            }
            if (candLen === 2) {
                if (inLen >= 4) continue;
                if (inLen === 3 && commonSubsequenceLen(low, itemLow) < 2) continue;
            }
            if (inLen === 1 && candLen > 3) continue;

            if (Math.abs(inLen - candLen) > allowedMax + 1) continue;

            const dist = damerauLevenshtein(low, itemLow);
            const isLongPrefix = inLen >= 4 && candLen >= 5 &&
                (itemLow.startsWith(low) || low.startsWith(itemLow)) &&
                Math.abs(candLen - inLen) <= 3;

            const maxAllowedForPair = Math.min(
                allowedMax,
                Math.max(1, Math.floor((inLen + candLen) / 3))
            );
            if (dist > maxAllowedForPair && !isLongPrefix) continue;

            const lcs = commonSubsequenceLen(low, itemLow);
            if (lcs === 0) continue;

            let score = dist * 100;
            score += Math.abs(inLen - candLen) * 12;
            score -= lcs * 8;
            if (low[0] === itemLow[0]) score -= 6;
            if (low[inLen - 1] === itemLow[candLen - 1]) score -= 5;
            if (preferredSet && (preferredSet.has(itemLow) || preferredSet.has(item))) {
                score -= 18;
            }
            if (isLongPrefix) {
                score = Math.min(score, 85 + Math.abs(candLen - inLen) * 10);
            }

            if (score < bestScore) {
                bestScore = score;
                bestMatch = item;
            }
        }
        return bestMatch;
    }

    function findClosestCssProperty(input) {
        return findClosestInCollection(input, KNOWN_CSS_PROPERTIES, 2);
    }

    /**
     * 文字列の類似度（Levenshtein距離）
     */
    function levenshtein(a, b) {
        return damerauLevenshtein(a, b);
    }

    /**
     * 文字列リテラルを考慮して一行コメント (//...) を除去する
     */
    function stripLineComment(line) {
        let inString = null;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            const next = line[i + 1];
            if (inString) {
                if (ch === '\\') {
                    i++;
                } else if (ch === inString) {
                    inString = null;
                }
                continue;
            }
            if (ch === '"' || ch === "'" || ch === '`') {
                inString = ch;
                continue;
            }
            if (ch === '/' && next === '/') {
                return line.substring(0, i);
            }
        }
        return line;
    }

    /**
     * エラー発生前後の差分行・削除境界・変更ハンクを精密に検出する（先頭・末尾の共通行を除外して行ズレを防止）
     */
    function computeDiffInfo(oldCode, newCode) {
        const changed = new Set();
        const deletedAnchors = new Set();
        const activeAnchors = new Set();
        const hunks = [];
        if (!oldCode || oldCode === newCode) {
            return { changed, deletedAnchors, activeAnchors, hunks };
        }

        const oldLines = oldCode.split('\n');
        const newLines = newCode.split('\n');
        const oldLen = oldLines.length;
        const newLen = newLines.length;

        let prefix = 0;
        while (prefix < oldLen && prefix < newLen && oldLines[prefix] === newLines[prefix]) {
            prefix++;
        }

        let oldEnd = oldLen - 1;
        let newEnd = newLen - 1;
        while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
            oldEnd--;
            newEnd--;
        }

        const m = oldEnd - prefix + 1;
        const n = newEnd - prefix + 1;

        if (m <= 0 && n <= 0) {
            return { changed, deletedAnchors, activeAnchors, hunks };
        }
        if (m <= 0) {
            for (let j = prefix; j <= newEnd; j++) {
                changed.add(j + 1);
                activeAnchors.add(j + 1);
            }
            hunks.push({
                oldStart: prefix + 1,
                oldEnd: prefix,
                newStart: prefix + 1,
                newEnd: newEnd + 1,
                oldLinesSlice: [],
                newLinesSlice: newLines.slice(prefix, newEnd + 1),
                anchorNewLine: prefix + 1
            });
            return { changed, deletedAnchors, activeAnchors, hunks };
        }
        if (n <= 0) {
            const anchor = Math.min(newLen, Math.max(1, prefix + 1));
            deletedAnchors.add(anchor);
            activeAnchors.add(anchor);
            hunks.push({
                oldStart: prefix + 1,
                oldEnd: oldEnd + 1,
                newStart: anchor,
                newEnd: anchor - 1,
                oldLinesSlice: oldLines.slice(prefix, oldEnd + 1),
                newLinesSlice: [],
                anchorNewLine: anchor
            });
            return { changed, deletedAnchors, activeAnchors, hunks };
        }

        if (m * n > 400000) {
            const oldSet = new Set(oldLines.slice(prefix, oldEnd + 1));
            for (let j = prefix; j <= newEnd; j++) {
                if (!oldSet.has(newLines[j])) {
                    changed.add(j + 1);
                    activeAnchors.add(j + 1);
                }
            }
            const anchor = Math.min(newLen, Math.max(1, prefix + 1));
            if (changed.size === 0) {
                deletedAnchors.add(anchor);
                activeAnchors.add(anchor);
            }
            hunks.push({
                oldStart: prefix + 1,
                oldEnd: oldEnd + 1,
                newStart: prefix + 1,
                newEnd: newEnd + 1,
                oldLinesSlice: oldLines.slice(prefix, oldEnd + 1),
                newLinesSlice: newLines.slice(prefix, newEnd + 1),
                anchorNewLine: changed.size > 0 ? Math.min(...changed) : anchor
            });
            return { changed, deletedAnchors, activeAnchors, hunks };
        }

        const cols = n + 1;
        const dp = new Int32Array((m + 1) * cols);
        for (let i = 1; i <= m; i++) {
            const oLine = oldLines[prefix + i - 1];
            const rowOff = i * cols;
            const prevOff = (i - 1) * cols;
            for (let j = 1; j <= n; j++) {
                if (oLine === newLines[prefix + j - 1]) {
                    dp[rowOff + j] = dp[prevOff + j - 1] + 1;
                } else {
                    const up = dp[prevOff + j];
                    const left = dp[rowOff + j - 1];
                    dp[rowOff + j] = up >= left ? up : left;
                }
            }
        }

        const pairs = [];
        let i = m;
        let j = n;
        while (i > 0 && j > 0) {
            if (oldLines[prefix + i - 1] === newLines[prefix + j - 1]) {
                pairs.push([i - 1, j - 1]);
                i--;
                j--;
            } else if (dp[(i - 1) * cols + j] >= dp[i * cols + (j - 1)]) {
                i--;
            } else {
                j--;
            }
        }
        pairs.reverse();
        pairs.push([m, n]);

        let prevOld = 0;
        let prevNew = 0;
        for (let p = 0; p < pairs.length; p++) {
            const [curOld, curNew] = pairs[p];
            if (curOld > prevOld || curNew > prevNew) {
                const oStart = prefix + prevOld;
                const oEnd = prefix + curOld;
                const nStart = prefix + prevNew;
                const nEnd = prefix + curNew;
                for (let k = nStart; k < nEnd; k++) {
                    changed.add(k + 1);
                    activeAnchors.add(k + 1);
                }
                const anchor = nEnd > nStart
                    ? (nStart + 1)
                    : Math.min(newLen, Math.max(1, nStart + 1));
                if (nEnd === nStart && oEnd > oStart) {
                    deletedAnchors.add(anchor);
                    activeAnchors.add(anchor);
                }
                hunks.push({
                    oldStart: oStart + 1,
                    oldEnd: oEnd,
                    newStart: nStart + 1,
                    newEnd: nEnd,
                    oldLinesSlice: oldLines.slice(oStart, oEnd),
                    newLinesSlice: newLines.slice(nStart, nEnd),
                    anchorNewLine: anchor
                });
            }
            prevOld = curOld + 1;
            prevNew = curNew + 1;
        }

        return { changed, deletedAnchors, activeAnchors, hunks };
    }

    /**
     * 変更された行（差分行）を検出する
     */
    function computeChangedLines(oldCode, newCode) {
        return computeDiffInfo(oldCode, newCode).changed;
    }

    /**
     * エラーオブジェクトを生成
     */
    function createIssue(line, col, message, hint, severity, lineText, isChangedByUser) {
        const safeLine = Math.max(1, line || 1);
        const safeCol = Math.max(1, col || 1);
        const safeMsg = message || '構文エラーがあります';
        return {
            line: safeLine,
            col: safeCol,
            column: safeCol,
            title: safeMsg,
            message: safeMsg,
            hint: hint || '入力内容を確認してください',
            severity: severity || 'error', // 'error' | 'warning'
            lineText: lineText !== undefined ? lineText : '',
            isChangedByUser: !!isChangedByUser
        };
    }

    /**
     * 1. 全角記号・全角数字・全角英字チェック（コメント内・文字列内・HTMLテキスト内は完全に除外）
     */
    function checkFullwidthCharacters(filename, code) {
        const issues = [];
        const lines = code.split('\n');

        const isHtml = filename.endsWith('.html');
        const isJs = filename.endsWith('.js');

        let inHtmlComment = false;  // <!-- -->
        let inBlockComment = false; // /* */
        let templateStack = [];     // 'TEMPLATE' または { type: 'EXPR', braces: number }
        let inScriptTag = false;    // for HTML <script>
        let inStyleTag = false;     // for HTML <style>

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            let inString = null; // '"' or "'"
            let inHtmlTag = false;
            let prevNonSpace = '';
            let lastWord = '';

            for (let c = 0; c < rawLine.length; c++) {
                const ch = rawLine[c];
                const next = rawLine[c + 1];
                const next3 = rawLine.substring(c, c + 4);
                const next2 = rawLine.substring(c, c + 3);

                const currentTemplateMode = templateStack.length > 0 ? templateStack[templateStack.length - 1] : null;
                const isInsideTemplateString = currentTemplateMode === 'TEMPLATE';

                // --- HTMLコメント判定 (<!-- ... -->) ---
                if (isHtml) {
                    if (inHtmlComment) {
                        if (next2 === '-->') {
                            inHtmlComment = false;
                            c += 2;
                        }
                        continue;
                    }
                    if (!inString && !inBlockComment && !isInsideTemplateString && next3 === '<!--') {
                        inHtmlComment = true;
                        c += 3;
                        continue;
                    }

                    // <script> と <style> の出入り
                    if (!inString && !inBlockComment && !isInsideTemplateString) {
                        const lowerRest = rawLine.substring(c).toLowerCase();
                        if (lowerRest.startsWith('<script')) inScriptTag = true;
                        if (lowerRest.startsWith('</script>')) inScriptTag = false;
                        if (lowerRest.startsWith('<style')) inStyleTag = true;
                        if (lowerRest.startsWith('</style>')) inStyleTag = false;

                        if (ch === '<') inHtmlTag = true;
                        if (ch === '>') {
                            inHtmlTag = false;
                            continue;
                        }
                    }

                    // HTMLで、タグの外側（通常の日本語テキスト）かつscript/style外は全角チェック不要
                    if (!inHtmlTag && !inScriptTag && !inStyleTag) {
                        continue;
                    }
                }

                // --- ブロックコメント中 (/* ... */) ---
                if (inBlockComment) {
                    if (ch === '*' && next === '/') {
                        inBlockComment = false;
                        c++;
                    }
                    continue;
                }

                // --- テンプレートリテラル文字列部分中 (`...`) ---
                if (isInsideTemplateString) {
                    if (ch === '\\' && c + 1 < rawLine.length) {
                        c++; // エスケープ
                        continue;
                    }
                    if (ch === '$' && next === '{') {
                        // 式補間開始
                        templateStack.push({ type: 'EXPR', braces: 1 });
                        c++;
                        continue;
                    }
                    if (ch === '`') {
                        templateStack.pop();
                        continue;
                    }
                    // テンプレートリテラル文字列内の全角文字（日本語テキスト）は完全に許容
                    continue;
                }

                // --- 通常の文字列リテラル判定 (", ') ---
                if (inString) {
                    if (ch === '\\' && c + 1 < rawLine.length) {
                        c++; // エスケープ
                    } else if (ch === inString) {
                        inString = null; // 文字列終了
                    }
                    // 文字列リテラル内の全角文字は完全に許容
                    continue;
                }

                // テンプレート補間式の中（${ ... }）での波括弧深度追跡
                if (currentTemplateMode && currentTemplateMode.type === 'EXPR') {
                    if (ch === '{') {
                        currentTemplateMode.braces++;
                    } else if (ch === '}') {
                        currentTemplateMode.braces--;
                        if (currentTemplateMode.braces === 0) {
                            templateStack.pop();
                            continue;
                        }
                    }
                }

                // --- JS / CSS / HTML内script・style のコメント開始判定 ---
                const inJsContext = isJs || (isHtml && inScriptTag && !inHtmlTag);
                const inCssContext = filename.endsWith('.css') || (isHtml && inStyleTag && !inHtmlTag);

                if (inJsContext || inCssContext) {
                    if (ch === '/' && next === '*') {
                        inBlockComment = true;
                        c++;
                        continue;
                    }
                    if (inJsContext && ch === '/' && next === '/') {
                        // 一行コメント以降は行末まで完全にスキップ
                        break;
                    }
                }

                // テンプレートリテラル開始
                if (inJsContext && ch === '`') {
                    templateStack.push('TEMPLATE');
                    prevNonSpace = '`';
                    lastWord = '';
                    continue;
                }

                // 通常文字列開始
                if (ch === '"' || ch === "'") {
                    inString = ch;
                    prevNonSpace = ch;
                    lastWord = '';
                    continue;
                }

                // 正規表現リテラルの判定とスキップ
                if (inJsContext && ch === '/') {
                    const isRegex = !prevNonSpace || /[(=:;,!&|?+\-*%^~<>{}\[]/.test(prevNonSpace) || /^(return|case|typeof|delete|void|in|instanceof|new|throw|yield|await)$/.test(lastWord);
                    if (isRegex) {
                        c++;
                        let inCharClass = false;
                        while (c < rawLine.length && (inCharClass || rawLine[c] !== '/')) {
                            if (rawLine[c] === '\\' && c + 1 < rawLine.length) {
                                c += 2;
                            } else {
                                if (rawLine[c] === '[') inCharClass = true;
                                else if (rawLine[c] === ']') inCharClass = false;
                                c++;
                            }
                        }
                        prevNonSpace = '/';
                        lastWord = '';
                        continue;
                    }
                }

                // 識別子・直前の非空白トークン追跡（除算 `/` と正規表現リテラル `/.../` の正確な区別のために必須）
                if (/[a-zA-Z0-9_$]/.test(ch)) {
                    lastWord += ch;
                } else if (!/\s/.test(ch)) {
                    lastWord = '';
                }
                if (!/\s/.test(ch)) {
                    prevNonSpace = ch;
                }

                // --- 全角記号チェック ---
                if (FULLWIDTH_CHARS[ch]) {
                    const info = FULLWIDTH_CHARS[ch];
                    issues.push(createIssue(
                        i + 1,
                        c + 1,
                        `全角の「${ch}」(${info.name}) が使われています`,
                        `キーボードを半角入力にして、${info.fix} に書き直してください`,
                        'error',
                        rawLine
                    ));
                    continue;
                }

                // --- 全角数字チェック (コメント・文字列外のみ) ---
                if (ch >= '０' && ch <= '９') {
                    issues.push(createIssue(
                        i + 1,
                        c + 1,
                        `全角数字の「${ch}」が入力されています`,
                        `半角数字の「${String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)}」に書き直してください`,
                        'error',
                        rawLine
                    ));
                    continue;
                }

                // --- 全角アルファベットチェック (コメント・文字列外のみ) ---
                if ((ch >= 'Ａ' && ch <= 'Ｚ') || (ch >= 'ａ' && ch <= 'ｚ')) {
                    const halfChar = String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
                    issues.push(createIssue(
                        i + 1,
                        c + 1,
                        `全角アルファベットの「${ch}」が入力されています`,
                        `キーボードを半角英数にして、半角の「${halfChar}」に書き直してください`,
                        'error',
                        rawLine
                    ));
                    continue;
                }

                // --- 全角日本語文字（ひらがな・カタカナ・漢字・CJK記号）チェック (コメント・文字列外のみ) ---
                const codePoint = ch.charCodeAt(0);
                // ひらがな: 0x3040 - 0x309F
                // カタカナ: 0x30A0 - 0x30FF
                // 漢字: 0x4E00 - 0x9FAF
                // CJK記号・句読点など: 0x3001 - 0x303F, 0x31F0 - 0x31FF
                const isHiragana = codePoint >= 0x3040 && codePoint <= 0x309F;
                const isKatakana = codePoint >= 0x30A0 && codePoint <= 0x30FF;
                const isKanji = codePoint >= 0x4E00 && codePoint <= 0x9FAF;
                const isCjkSymbol = (codePoint >= 0x3001 && codePoint <= 0x303F) || (codePoint >= 0x31F0 && codePoint <= 0x31FF);

                if (isHiragana || isKatakana || isKanji || isCjkSymbol) {
                    const kind = isHiragana ? 'ひらがな' : (isKatakana ? 'カタカナ' : (isKanji ? '漢字' : '全角記号'));
                    issues.push(createIssue(
                        i + 1,
                        c + 1,
                        `コード内に全角の${kind}「${ch}」が入力されています`,
                        `キーボードを「半角英数」入力にして書き直してください（日本語入力ONのまま打ってしまった可能性があります）`,
                        'error',
                        rawLine
                    ));
                    continue;
                }
            }
        }

        return issues;
    }

    /**
     * 2. クォート閉じ忘れチェック（コメント外のみ）
     */
    /**
     * 2. クォート閉じ忘れチェック（コメント・正規表現外のみ）
     */
    function checkUnclosedQuotes(filename, code) {
        if (filename.endsWith('.html')) return []; // HTMLは checkHTML 内で属性・タグごとに検査

        const issues = [];
        const lines = code.split('\n');
        let inMultiComment = false;
        let inTemplateLiteral = false;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            let inString = null;
            let startCol = 0;
            let prevNonSpace = '';
            let lastWord = '';

            for (let c = 0; c < line.length; c++) {
                const ch = line[c];
                const next = line[c + 1];

                if (inMultiComment) {
                    if (ch === '*' && next === '/') {
                        inMultiComment = false;
                        c++;
                    }
                    continue;
                }

                if (inTemplateLiteral) {
                    if (ch === '\\' && c + 1 < line.length) {
                        c++;
                    } else if (ch === '`') {
                        inTemplateLiteral = false;
                    }
                    continue;
                }

                if (inString) {
                    if (ch === '\\' && c + 1 < line.length) {
                        c++;
                    } else if (ch === inString) {
                        inString = null;
                    }
                    continue;
                }

                // 一行コメント
                if (ch === '/' && next === '/') {
                    break;
                }

                // 複数行コメント開始
                if (ch === '/' && next === '*') {
                    inMultiComment = true;
                    c++;
                    continue;
                }

                // テンプレートリテラル開始
                if (ch === '`') {
                    inTemplateLiteral = true;
                    prevNonSpace = '`';
                    lastWord = '';
                    continue;
                }

                // 文字列開始
                if (ch === '"' || ch === "'") {
                    inString = ch;
                    startCol = c + 1;
                    prevNonSpace = ch;
                    lastWord = '';
                    continue;
                }

                // 正規表現リテラルの判定とスキップ
                if (ch === '/') {
                    const isRegex = !prevNonSpace || /[(=:;,!&|?+\-*%^~<>{}\\[]/.test(prevNonSpace) || /^(return|case|typeof|delete|void)$/.test(lastWord);
                    if (isRegex) {
                        c++;
                        let inCharClass = false;
                        while (c < line.length && (inCharClass || line[c] !== '/')) {
                            if (line[c] === '\\' && c + 1 < line.length) {
                                c += 2;
                            } else {
                                if (line[c] === '[') inCharClass = true;
                                else if (line[c] === ']') inCharClass = false;
                                c++;
                            }
                        }
                        prevNonSpace = '/';
                        lastWord = '';
                        continue;
                    }
                }

                if (/[a-zA-Z0-9_$]/.test(ch)) {
                    lastWord += ch;
                } else if (!/\s/.test(ch)) {
                    lastWord = '';
                }
                if (!/\s/.test(ch)) {
                    prevNonSpace = ch;
                }
            }

            if (inString && !inMultiComment && !inTemplateLiteral) {
                issues.push(createIssue(
                    i + 1,
                    startCol,
                    `文字列を囲む「 ${inString} 」が閉じていません`,
                    `値の最後に「 ${inString} 」を付けて正しく閉じてください`,
                    'error',
                    line
                ));
            }
        }

        return issues;
    }

    /**
     * コード行配列からコメント・文字列・正規表現を除いた有効な括弧の出現数を集計するヘルパー
     */
    function countCleanBracketsInLines(linesArr) {
        const counts = { '{': 0, '}': 0, '[': 0, ']': 0, '(': 0, ')': 0 };
        if (!Array.isArray(linesArr) || linesArr.length === 0) return counts;
        const text = stripJsCommentsAndLiterals(linesArr.join('\n'));
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (counts[ch] !== undefined) counts[ch]++;
        }
        return counts;
    }

    /**
     * 3. 括弧の対応チェック ({ }, [ ], ( )) + エラー発生前後の差分ハンクによる原因箇所特定
     */
    function checkBracketPairs(filename, code, diffInfo) {
        // HTMLはタグ体系が別なので対象外
        if (filename.endsWith('.html')) return [];

        const issues = [];
        const stack = [];
        const lines = code.split('\n');

        const BRACKET_PAIRS = {
            '}': { open: '{', name: '波括弧 { }' },
            ']': { open: '[', name: '角括弧 [ ]' },
            ')': { open: '(', name: '丸括弧 ( )' }
        };
        const OPEN_TO_CLOSE = { '{': '}', '[': ']', '(': ')' };

        const hunkDeltas = (diffInfo && Array.isArray(diffInfo.hunks))
            ? diffInfo.hunks.map(h => {
                const oldC = countCleanBracketsInLines(h.oldLinesSlice);
                const newC = countCleanBracketsInLines(h.newLinesSlice);
                return {
                    anchorLine: Math.min(lines.length, Math.max(1, h.anchorNewLine || 1)),
                    newStart: h.newStart,
                    newEnd: h.newEnd,
                    delta: {
                        '{': newC['{'] - oldC['{'],
                        '}': newC['}'] - oldC['}'],
                        '[': newC['['] - oldC['['],
                        ']': newC[']'] - oldC[']'],
                        '(': newC['('] - oldC['('],
                        ')': newC[')'] - oldC[')']
                    }
                };
            })
            : [];

        const isLineTouched = (ln) => Boolean(diffInfo && diffInfo.activeAnchors && diffInfo.activeAnchors.has(ln));

        let inMultiComment = false;
        const templateStack = [];
        let prevNonSpace = '';
        let lastWord = '';

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            let inString = null;

            for (let c = 0; c < line.length; c++) {
                const ch = line[c];
                const next = line[c + 1];
                const topTpl = templateStack.length > 0 ? templateStack[templateStack.length - 1] : null;
                const inTemplateText = topTpl === 'TEMPLATE';

                if (inMultiComment) {
                    if (ch === '*' && next === '/') {
                        inMultiComment = false;
                        c++;
                    }
                    continue;
                }

                if (inTemplateText) {
                    if (ch === '\\' && c + 1 < line.length) {
                        c++;
                    } else if (ch === '$' && next === '{') {
                        templateStack.push({ type: 'EXPR', braces: 1 });
                        stack.push({ char: '{', line: i + 1, col: c + 2, lineText: line });
                        c++;
                    } else if (ch === '`') {
                        templateStack.pop();
                    }
                    continue;
                }

                if (inString) {
                    if (ch === '\\' && c + 1 < line.length) {
                        c++;
                    } else if (ch === inString) {
                        inString = null;
                    }
                    continue;
                }

                if (ch === '/' && next === '/') break;

                if (ch === '/' && next === '*') {
                    inMultiComment = true;
                    c++;
                    continue;
                }

                if (ch === '`') {
                    templateStack.push('TEMPLATE');
                    prevNonSpace = '`';
                    lastWord = '';
                    continue;
                }

                if (topTpl && topTpl.type === 'EXPR') {
                    if (ch === '{') topTpl.braces++;
                    else if (ch === '}') {
                        topTpl.braces--;
                        if (topTpl.braces === 0) {
                            templateStack.pop();
                        }
                    }
                }

                if (ch === '"' || ch === "'") {
                    inString = ch;
                    prevNonSpace = ch;
                    lastWord = '';
                    continue;
                }

                if (ch === '/') {
                    const isRegex = !prevNonSpace || /[(=:;,!&|?+\-*%^~<>{}\\[]/.test(prevNonSpace) || /^(return|case|typeof|delete|void)$/.test(lastWord);
                    if (isRegex) {
                        c++;
                        let inCharClass = false;
                        while (c < line.length && (inCharClass || line[c] !== '/')) {
                            if (line[c] === '\\' && c + 1 < line.length) {
                                c += 2;
                            } else {
                                if (line[c] === '[') inCharClass = true;
                                else if (line[c] === ']') inCharClass = false;
                                c++;
                            }
                        }
                        prevNonSpace = '/';
                        lastWord = '';
                        continue;
                    }
                }

                if (ch === '{' || ch === '[' || ch === '(') {
                    stack.push({ char: ch, line: i + 1, col: c + 1, lineText: line });
                } else if (ch === '}' || ch === ']' || ch === ')') {
                    const expected = BRACKET_PAIRS[ch];
                    const curLine = i + 1;
                    if (stack.length === 0) {
                        let causeHunk = null;
                        if (!isLineTouched(curLine)) {
                            for (let hIdx = hunkDeltas.length - 1; hIdx >= 0; hIdx--) {
                                const hd = hunkDeltas[hIdx];
                                if (hd.anchorLine <= curLine && hd.delta[expected.open] < 0) {
                                    causeHunk = hd;
                                    hd.delta[expected.open]++;
                                    break;
                                }
                            }
                        }
                        if (causeHunk) {
                            const cLine = causeHunk.anchorLine;
                            issues.push(createIssue(
                                cLine,
                                1,
                                `この付近にあった開き括弧「 ${expected.open} 」が消えているため、括弧の対応が崩れています（行 ${curLine} の「${ch}」が余っています）`,
                                `直前に編集した行 ${cLine} 付近に開き括弧「 ${expected.open} 」を補うか確認してください`,
                                'error',
                                lines[cLine - 1] || '',
                                true
                            ));
                        } else {
                            issues.push(createIssue(
                                curLine,
                                c + 1,
                                `余分な閉じ括弧「 ${ch} 」があります`,
                                `対応する開き括弧がないため、この「 ${ch} 」を削除するか開き括弧「 ${expected.open} 」を確認してください`,
                                'error',
                                line,
                                isLineTouched(curLine)
                            ));
                        }
                    } else {
                        const top = stack[stack.length - 1];
                        if (top.char === expected.open) {
                            stack.pop();
                        } else {
                            const neededClose = OPEN_TO_CLOSE[top.char];
                            let missingCloseHunk = null;
                            for (let hIdx = 0; hIdx < hunkDeltas.length; hIdx++) {
                                const hd = hunkDeltas[hIdx];
                                if (hd.anchorLine >= top.line && hd.anchorLine <= curLine && hd.delta[neededClose] < 0) {
                                    missingCloseHunk = hd;
                                    hd.delta[neededClose]++;
                                    break;
                                }
                            }
                            if (missingCloseHunk) {
                                stack.pop();
                                if (stack.length > 0 && stack[stack.length - 1].char === expected.open) {
                                    stack.pop();
                                }
                                const cLine = missingCloseHunk.anchorLine;
                                issues.push(createIssue(
                                    cLine,
                                    1,
                                    `この付近にあった閉じ括弧「 ${neededClose} 」が消えているため、行 ${top.line} の「 ${top.char} 」が閉じられていません`,
                                    `直前に編集した行 ${cLine} 付近に閉じ括弧「 ${neededClose} 」を追加してください`,
                                    'error',
                                    lines[cLine - 1] || '',
                                    true
                                ));
                            } else if (isLineTouched(top.line) && !isLineTouched(curLine)) {
                                stack.pop();
                                issues.push(createIssue(
                                    top.line,
                                    top.col,
                                    `括弧の種類が一致していません（この「${top.char}」に対して行 ${curLine} が「${ch}」で閉じています）`,
                                    `行 ${top.line} の開き括弧を「${expected.open}」にするか、対応する閉じ括弧「${neededClose}」を追加してください`,
                                    'error',
                                    top.lineText,
                                    true
                                ));
                            } else {
                                stack.pop();
                                issues.push(createIssue(
                                    curLine,
                                    c + 1,
                                    `括弧の種類が一致していません（行 ${top.line} の「${top.char}」に対して「${ch}」で閉じています）`,
                                    `「${top.char}」に対応する閉じ括弧「${neededClose}」を使用してください`,
                                    'error',
                                    line,
                                    isLineTouched(curLine)
                                ));
                            }
                        }
                    }
                }

                if (/[a-zA-Z0-9_$]/.test(ch)) {
                    lastWord += ch;
                } else if (!/\s/.test(ch)) {
                    lastWord = '';
                }
                if (!/\s/.test(ch)) {
                    prevNonSpace = ch;
                }
            }
        }

        while (stack.length > 0) {
            const unclosed = stack.pop();
            const neededClose = OPEN_TO_CLOSE[unclosed.char];
            const pairName = unclosed.char === '{' ? '波括弧「 } 」' : (unclosed.char === '[' ? '角括弧「 ] 」' : '丸括弧「 ) 」');

            let causeHunk = null;
            if (!isLineTouched(unclosed.line)) {
                for (let hIdx = 0; hIdx < hunkDeltas.length; hIdx++) {
                    const hd = hunkDeltas[hIdx];
                    if (hd.anchorLine >= unclosed.line && hd.delta[neededClose] < 0) {
                        causeHunk = hd;
                        hd.delta[neededClose]++;
                        break;
                    }
                }
            }

            if (causeHunk) {
                const cLine = causeHunk.anchorLine;
                issues.push(createIssue(
                    cLine,
                    1,
                    `この付近にあった閉じ括弧「 ${neededClose} 」が消えているため、行 ${unclosed.line} の「 ${unclosed.char} 」が閉じられていません`,
                    `直前に編集した行 ${cLine} 付近に閉じ${pairName}を補ってください`,
                    'error',
                    lines[cLine - 1] || '',
                    true
                ));
            } else {
                issues.push(createIssue(
                    unclosed.line,
                    unclosed.col,
                    `開き括弧「 ${unclosed.char} 」が最後まで閉じられていません`,
                    `対応する位置に閉じ括弧 ${pairName} を追加してください`,
                    'error',
                    unclosed.lineText,
                    isLineTouched(unclosed.line)
                ));
            }
        }

        return issues;
    }

    /**
     * CSS色文字列として有効か判定するヘルパー
     */
    function isValidCssColorString(str) {
        if (!str || typeof str !== 'string') return false;
        const s = str.trim();
        if (s.startsWith('#')) {
            const hex = s.slice(1);
            return /^[0-9a-fA-F]+$/.test(hex) && (hex.length === 3 || hex.length === 4 || hex.length === 6 || hex.length === 8);
        }
        if (/^(rgba?|hsla?)\s*\([^)]+\)$/i.test(s)) return true;
        return VALID_CSS_COLOR_NAMES.has(s.toLowerCase());
    }

    // config.js のプロパティごとの期待される型・制約定義
    const CONFIG_PROPERTY_SPECS = {
        'game.maxWaves': { type: 'number', min: 1, max: 10 },
        'game.difficulty': { type: 'enum', values: ['easy', 'normal', 'hard'] },
        'player.speed': { type: 'number', min: 0, max: 100 },
        'player.color': { type: 'color' },
        'player.lives': { type: 'number', min: 0, max: 99999 },
        'player.maxBullets': { type: 'number', min: 1, max: 300 },
        'player.fireInterval': { type: 'number', min: 1, max: 300 },
        'player.muzzle': { type: 'muzzle' },
        'bullet.speed': { type: 'number', min: -200, max: 0, warnPositive: true },
        'bullet.color': { type: 'color' },
        'bullet.width': { type: 'number', min: 1, max: 480 },
        'bullet.height': { type: 'number', min: 1, max: 200 },
        'enemy.rows': { type: 'number', min: 1, max: 12 },
        'enemy.cols': { type: 'number', min: 1, max: 20 },
        'enemy.speed': { type: 'number', min: 0.1, max: 50 },
        'enemy.dropAmount': { type: 'number', min: 0, max: 100 },
        'enemy.shootInterval': { type: 'number', min: 1, max: 600 },
        'enemy.bulletSpeed': { type: 'number', min: 0.5, max: 50 },
        'enemy.colors': { type: 'colorArray' },
        'enemy.scores': { type: 'numberArray' },
        'enemy.hardHpBoost': { type: 'boolean' },
        'bunker.enabled': { type: 'boolean' },
        'bunker.count': { type: 'number', min: 0, max: 8 },
        'bunker.color': { type: 'color' },
        'bunker.regenerateEachWave': { type: 'boolean' },
        'bunker.passThroughPlayer': { type: 'boolean' },
        'ufo.enabled': { type: 'boolean' },
        'ufo.speed': { type: 'number', min: 0.5, max: 50 },
        'ufo.bonusScore': { type: 'number', min: 0, max: 99999999 },
        'ufo.score': { type: 'number', min: 0, max: 99999999 },
        'ufo.interval': { type: 'number', min: 1, max: 120 },
        'ufo.color': { type: 'color' },
        'display.background': { type: 'enum', values: ['space-bg', 'space-nebula', 'black'] },
        'display.sound': { type: 'boolean' },
        'display.canvasWidth': { type: 'number', min: 100, max: 2000 },
        'display.canvasHeight': { type: 'number', min: 100, max: 2000 },
        'display.scale': { type: 'number', min: 0.1, max: 5 }
    };

    const REQUIRED_CONFIG_SECTIONS = ['game', 'player', 'bullet', 'enemy', 'bunker', 'ufo', 'display', 'sprites'];

    const REQUIRED_CONFIG_PROPERTIES = {
        game: ['maxWaves', 'difficulty'],
        player: ['speed', 'color', 'lives', 'maxBullets', 'fireInterval', 'muzzle'],
        bullet: ['speed', 'color', 'width', 'height'],
        enemy: ['rows', 'cols', 'speed', 'dropAmount', 'shootInterval', 'bulletSpeed', 'colors', 'scores', 'hardHpBoost'],
        bunker: ['enabled', 'count', 'color', 'regenerateEachWave', 'passThroughPlayer'],
        ufo: ['enabled', 'speed', 'bonusScore', 'interval', 'color'],
        display: ['background', 'sound'],
        sprites: ['player', 'squid', 'crab', 'octopus', 'ufo']
    };

    /**
     * 4. config.js 固有の初心者ミス＆タイポ・設定値・実行時エラー検知
     * （差分行だけでなくファイル全体の構造・型・値域・スプライト整合性を常時検証）
     */
    function checkConfigSchemaAndTraps(code, changedLines) {
        const issues = [];
        const lines = code.split('\n');

        let currentSection = null;
        let currentSpriteKey = null;
        let currentArrayPropKey = null;
        let spriteExpectedWidth = 0;
        let inBlockComment = false;
        let braceDepth = 0;
        let bracketDepth = 0;
        const seenTopSections = new Map(); // secName -> firstLine
        const allSectionPropKeys = new Map(); // secName -> Map(key -> firstLine)
        let sectionPropKeys = new Map();   // key -> firstLine

        // 事前に各行のコメント除去済みテキストを計算
        const cleanLines = lines.map(rawLine => {
            let line = rawLine;
            if (inBlockComment) {
                const closeIdx = line.indexOf('*/');
                if (closeIdx !== -1) {
                    inBlockComment = false;
                    line = line.substring(closeIdx + 2);
                } else {
                    return '';
                }
            }
            while (true) {
                const openIdx = line.indexOf('/*');
                if (openIdx === -1) break;
                const closeIdx = line.indexOf('*/', openIdx + 2);
                if (closeIdx !== -1) {
                    line = line.substring(0, openIdx) + line.substring(closeIdx + 2);
                } else {
                    inBlockComment = true;
                    line = line.substring(0, openIdx);
                    break;
                }
            }
            return stripLineComment(line).trim();
        });

        // 文字列外の括弧深度変化を数えるヘルパー
        function countStructuralDeltas(str) {
            let dBrace = 0;
            let dBracket = 0;
            let inStr = null;
            for (let k = 0; k < str.length; k++) {
                const ch = str[k];
                if (inStr) {
                    if (ch === '\\') k++;
                    else if (ch === inStr) inStr = null;
                    continue;
                }
                if (ch === '"' || ch === "'" || ch === '`') {
                    inStr = ch;
                    continue;
                }
                if (ch === '{') dBrace++;
                else if (ch === '}') dBrace--;
                else if (ch === '[') dBracket++;
                else if (ch === ']') dBracket--;
            }
            return { dBrace, dBracket };
        }

        // GameConfig 宣言自体のタイポ検知 (例: const GameConfg = {)
        let hasGameConfigDecl = false;
        for (let i = 0; i < cleanLines.length; i++) {
            const cl = cleanLines[i];
            if (!cl) continue;
            const declMatch = cl.match(/^(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*=/);
            if (declMatch) {
                if (declMatch[1] === 'GameConfig') {
                    hasGameConfigDecl = true;
                } else if (levenshtein(declMatch[1].toLowerCase(), 'gameconfig') <= 3) {
                    issues.push(createIssue(
                        i + 1,
                        lines[i].indexOf(declMatch[1]) + 1,
                        `設定オブジェクト名「${declMatch[1]}」が間違っています（「GameConfig」のスペルミス）`,
                        `ゲーム本体が読み込めるよう「const GameConfig = {」に修正してください`,
                        'error',
                        lines[i]
                    ));
                    hasGameConfigDecl = true;
                }
            } else if (/^(?:window\.)?GameConfig\s*=/.test(cl)) {
                hasGameConfigDecl = true;
            }
        }

        if (!hasGameConfigDecl && cleanLines.some(l => l.length > 0)) {
            issues.push(createIssue(
                1,
                1,
                `config.js 内に「GameConfig」の定義が見つかりません`,
                `先頭に「const GameConfig = {」があるか確認してください`,
                'error',
                lines[0] || ''
            ));
        }

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            const clean = cleanLines[i];
            if (!clean) continue;

            const depthBefore = braceDepth;
            const bracketBefore = bracketDepth;
            const deltas = countStructuralDeltas(clean);

            // GameConfig の外 (depthBefore === 0) に不要なコード・プロパティが書かれている場合
            if (depthBefore === 0) {
                const isGameConfigLine = /^(?:(?:const|let|var)\s+[a-zA-Z0-9_$]+\s*=|(?:window\.)?GameConfig\s*=)/.test(clean) ||
                    /^if\s*\(\s*typeof\s+window\b/.test(clean) ||
                    /^window\.GameConfig\s*=\s*GameConfig\b/.test(clean) ||
                    clean === '};' || clean === '}';
                if (!isGameConfigLine) {
                    issues.push(createIssue(
                        i + 1,
                        Math.max(1, rawLine.search(/\S/) + 1),
                        `GameConfig の「 { ... }; 」の外に不要な記述「${clean.slice(0, 30)}」があります`,
                        `設定項目はすべて「const GameConfig = { ... };」の各カテゴリ（player, bullet など）の中に書いてください`,
                        'error',
                        rawLine
                    ));
                }
            }

            // トップレベルセクション開始の検知 (braceDepth === 1 のときのみ: game: {, player: { 等)
            const sectionMatch = clean.match(/^([^\s:{}]+)\s*:\s*\{/);
            if (sectionMatch && depthBefore === 1) {
                const secName = sectionMatch[1].replace(/^["']|["']$/g, '');
                if (seenTopSections.has(secName)) {
                    issues.push(createIssue(
                        i + 1,
                        Math.max(1, rawLine.indexOf(secName) + 1),
                        `設定カテゴリ「${secName}」が重複して定義されています（行 ${seenTopSections.get(secName)} にもあります）`,
                        `同じカテゴリが2つあると片方の設定が上書きされて消えてしまいます。1つにまとめてください`,
                        'error',
                        rawLine
                    ));
                } else {
                    seenTopSections.set(secName, i + 1);
                }

                if (!KNOWN_CONFIG_SCHEMA[secName]) {
                    let closestSec = null;
                    let minDist = 999;
                    for (const knownSec of KNOWN_TOP_SECTIONS) {
                        const d = levenshtein(secName.toLowerCase(), knownSec.toLowerCase());
                        if (d < minDist) {
                            minDist = d;
                            closestSec = knownSec;
                        }
                    }
                    if (minDist <= 3) {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.indexOf(secName) + 1,
                            `「${secName}」という設定カテゴリはありません（「${closestSec}」のスペルミスではありませんか？）`,
                            `カテゴリ名を「${closestSec}」に書き直してください`,
                            'error',
                            rawLine
                        ));
                    } else {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.indexOf(secName) + 1,
                            `未知の設定カテゴリ「${secName}」です`,
                            `有効なカテゴリは ${KNOWN_TOP_SECTIONS.map(s => `「${s}」`).join('、')} です`,
                            'error',
                            rawLine
                        ));
                    }
                }
                currentSection = secName;
                currentSpriteKey = null;
                currentArrayPropKey = null;
                sectionPropKeys = new Map();
                allSectionPropKeys.set(secName, sectionPropKeys);
                braceDepth += deltas.dBrace;
                bracketDepth += deltas.dBracket;
                continue;
            }

            // GameConfig 直下 (depthBefore === 1) にカテゴリ（{...}）以外の項目が直接書かれた場合 (例: speed: 10)
            if (depthBefore === 1 && clean !== '};' && clean !== '}' && clean !== '},') {
                const strayTopMatch = clean.match(/^([^\s:{}]+)\s*:\s*(.+)$/);
                if (strayTopMatch) {
                    const strayKey = strayTopMatch[1].replace(/^["']|["']$/g, '');
                    issues.push(createIssue(
                        i + 1,
                        Math.max(1, rawLine.indexOf(strayKey) + 1),
                        `「${strayKey}」がカテゴリの外（GameConfig直下）に書かれています`,
                        KNOWN_CONFIG_SCHEMA[strayKey]
                            ? `カテゴリ「${strayKey}」は「${strayKey}: { ... },」のように波括弧 { } で囲んでください`
                            : `「player: { ... }」や「bullet: { ... }」など対応するカテゴリの波括弧 { } の中に記述してください`,
                        'error',
                        rawLine
                    ));
                } else {
                    issues.push(createIssue(
                        i + 1,
                        Math.max(1, rawLine.search(/\S/) + 1),
                        `GameConfig 直下に不正な記述「${clean.slice(0, 30)}」があります`,
                        `不要な文字を削除するか、正しいカテゴリ（player: { ... } など）の中に記述してください`,
                        'error',
                        rawLine
                    ));
                }
            }

            // sprites セクション内の各スプライト配列開始検知 (player: [ 等)
            if (currentSection === 'sprites' && depthBefore === 2) {
                const spriteMatch = clean.match(/^([^\s:\[\]{}]+)\s*:\s*\[(.*)/);
                if (spriteMatch) {
                    currentSpriteKey = spriteMatch[1].replace(/^["']|["']$/g, '');
                    spriteExpectedWidth = 0;
                    if (sectionPropKeys.has(currentSpriteKey)) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(currentSpriteKey) + 1),
                            `スプライト「${currentSpriteKey}」が重複して定義されています（行 ${sectionPropKeys.get(currentSpriteKey)} にもあります）`,
                            `重複している「${currentSpriteKey}」の片方を削除してください`,
                            'error',
                            rawLine
                        ));
                    } else {
                        sectionPropKeys.set(currentSpriteKey, i + 1);
                    }
                    if (!KNOWN_CONFIG_SCHEMA.sprites.includes(currentSpriteKey)) {
                        const closestSp = findClosestInCollection(currentSpriteKey, KNOWN_CONFIG_SCHEMA.sprites, 3);
                        issues.push(createIssue(
                            i + 1,
                            rawLine.indexOf(currentSpriteKey) + 1,
                            `「${currentSpriteKey}」というキャラクター設定はありません${closestSp ? `（「${closestSp}」のスペルミスではありませんか？）` : ''}`,
                            `有効なキャラクター名は ${KNOWN_CONFIG_SCHEMA.sprites.map(s => `「${s}」`).join('、')} です`,
                            'error',
                            rawLine
                        ));
                    }
                    // 同一行に要素が書かれている場合 (例: player: ["00200", ...) の検査
                    const inlineRest = spriteMatch[2].replace(/\][\s,;]*$/, '').trim();
                    if (inlineRest) {
                        const strMatches = inlineRest.match(/["']([^"']*)["']/g) || [];
                        for (const sm of strMatches) {
                            const rowStr = sm.slice(1, -1);
                            if (!/^[01]+$/.test(rowStr)) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf(sm) + 1),
                                    `ドット絵（${currentSpriteKey}）のデータには半角の「0」と「1」だけを使えます`,
                                    `「1」が色あり、「0」が透明です。他の文字やスペースが混ざっていないか確認してください`,
                                    'error',
                                    rawLine
                                ));
                            } else if (spriteExpectedWidth === 0) {
                                spriteExpectedWidth = rowStr.length;
                            } else if (rowStr.length !== spriteExpectedWidth) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf(sm) + 1),
                                    `ドット絵（${currentSpriteKey}）の横の文字数（${rowStr.length}文字）が他の行（${spriteExpectedWidth}文字）と揃っていません`,
                                    `すべての行の「0」「1」の数を ${spriteExpectedWidth} 文字に揃えてください`,
                                    'error',
                                    rawLine
                                ));
                            }
                        }
                    }
                } else {
                    // sprites 内で配列以外の値が指定された場合 (例: player: 123)
                    const nonArrSprite = clean.match(/^([^\s:\[\]{}]+)\s*:\s*(.+?)\s*,?$/);
                    if (nonArrSprite && !nonArrSprite[2].startsWith('[')) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(nonArrSprite[2]) + 1),
                            `ドット絵（${nonArrSprite[1]}）は「 [ "010...", ... ] 」のように配列（[ ]）で指定してください`,
                            `"0" と "1" の文字列を角括弧 [ ] の中に並べて記述してください`,
                            'error',
                            rawLine
                        ));
                    }
                }
            }

            // スプライト配列内のドット絵行チェック ("00011000" 等)
            if (currentSection === 'sprites' && currentSpriteKey && bracketBefore >= 1) {
                const rowStrMatch = clean.match(/^["']([^"']*)["']\s*,?$/);
                if (rowStrMatch) {
                    const rowStr = rowStrMatch[1];
                    if (!/^[01]+$/.test(rowStr)) {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.indexOf(rowStrMatch[0]) + 1,
                            `ドット絵（${currentSpriteKey}）のデータには半角の「0」と「1」だけを使えます`,
                            `「1」が色あり、「0」が透明です。他の文字やスペースが混ざっていないか確認してください`,
                            'error',
                            rawLine
                        ));
                    } else {
                        if (spriteExpectedWidth === 0) {
                            spriteExpectedWidth = rowStr.length;
                        } else if (rowStr.length !== spriteExpectedWidth) {
                            issues.push(createIssue(
                                i + 1,
                                rawLine.indexOf(rowStrMatch[0]) + 1,
                                `ドット絵（${currentSpriteKey}）の横の文字数（${rowStr.length}文字）が他の行（${spriteExpectedWidth}文字）と揃っていません`,
                                `すべての行の「0」「1」の数を ${spriteExpectedWidth} 文字に揃えてください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                } else if (clean !== ']' && clean !== '],' && clean !== '[' && !clean.startsWith('[')) {
                    issues.push(createIssue(
                        i + 1,
                        Math.max(1, rawLine.search(/\S/) + 1),
                        `ドット絵（${currentSpriteKey}）の各行は「"001100"」のようにダブルクォート（" "）で囲んだ0と1の文字列にしてください`,
                        `数値や他の記号ではなく、"0" と "1" だけの文字列を「 " " 」で囲んでください`,
                        'error',
                        rawLine
                    ));
                }
            }

            // enemy.colors / enemy.scores 配列内の複数行要素検証
            if (currentSection === 'enemy' && bracketBefore >= 1) {
                if (currentArrayPropKey === 'colors') {
                    const colorElemMatch = clean.match(/^["']([^"']*)["']\s*,?$/);
                    if (colorElemMatch) {
                        const cVal = colorElemMatch[1];
                        if (!isValidCssColorString(cVal)) {
                            issues.push(createIssue(
                                i + 1,
                                rawLine.indexOf(colorElemMatch[0]) + 1,
                                `敵のカラーコード「"${cVal}"」の形式が正しくありません`,
                                `「"#FFFF00"」のように「#」＋6桁（または3桁）の16進数（0〜9, A〜F）で指定してください`,
                                'error',
                                rawLine
                            ));
                        }
                    } else if (clean !== ']' && clean !== '],' && !/^#[0-9a-zA-Z]+\s*,?$/.test(clean)) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.search(/\S/) + 1),
                            `enemy.colors 配列には「"#FFFF00"」のような色コード文字列を指定してください`,
                            `色を「 " " 」で囲んだカラーコード（例: "#00FFFF"）で指定してください`,
                            'error',
                            rawLine
                        ));
                    }
                } else if (currentArrayPropKey === 'scores') {
                    if (clean !== ']' && clean !== '],') {
                        const items = clean.replace(/,\s*$/, '').split(',');
                        for (const it of items) {
                            const t = it.trim();
                            if (!t) continue;
                            if (!/^[+-]?\d+(\.\d+)?$/.test(t) || Number(t) < 0) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf(t) + 1),
                                    `enemy.scores の得点「${t}」には 0 以上の数値を指定してください`,
                                    `クォート（" "）で囲まずに半角の数値（例: 30, 20, 10）で指定してください`,
                                    'error',
                                    rawLine
                                ));
                            }
                        }
                    }
                }
            }

            // 代入記号イコールの誤用 (speed = 5)
            const assignMatch = clean.match(/^([^\s:{}]+)\s*=\s*(.+)$/);
            if (assignMatch && !clean.startsWith('const ') && !clean.startsWith('let ') && !clean.startsWith('var ') && !clean.startsWith('window.')) {
                issues.push(createIssue(
                    i + 1,
                    rawLine.indexOf('=') + 1,
                    `オブジェクトの設定では「 = 」ではなく「 : 」（コロン）を使います`,
                    `「 ${assignMatch[1]}: ${assignMatch[2]} 」のようにコロンに書き直してください`,
                    'error',
                    rawLine
                ));
                braceDepth += deltas.dBrace;
                bracketDepth += deltas.dBracket;
                continue;
            }

            // コロン抜け (speed 5)
            const missingColonMatch = clean.match(/^([a-zA-Z_$][a-zA-Z0-9_$]*)\s+([0-9"'{[a-zA-Z#-])/);
            if (missingColonMatch && !clean.startsWith('return ') && !clean.startsWith('const ') && !clean.startsWith('let ') && !clean.startsWith('var ')) {
                issues.push(createIssue(
                    i + 1,
                    rawLine.indexOf(missingColonMatch[1]) + missingColonMatch[1].length + 1,
                    `項目名「${missingColonMatch[1]}」の後にコロン（:）がありません`,
                    `「${missingColonMatch[1]}: 」のようにコロンを付けて値を指定してください`,
                    'error',
                    rawLine
                ));
                braceDepth += deltas.dBrace;
                bracketDepth += deltas.dBracket;
                continue;
            }

            // 値の抜け (speed: , または difficulty: のようにコロンの後に値がない)
            if (/^[^\s:{}]+?\s*:\s*[,;]?\s*$/.test(clean)) {
                issues.push(createIssue(
                    i + 1,
                    rawLine.indexOf(':') + 1,
                    `設定値が入力されていません（コロンの後に値がありません）`,
                    `コロンの後に数値や文字列（"..."）などの設定値を入力してください`,
                    'error',
                    rawLine
                ));
                braceDepth += deltas.dBrace;
                bracketDepth += deltas.dBracket;
                continue;
            }

            // カタカナ長音記号「ー」でマイナスを書いてしまった場合 (例: speed: ー8)
            const chouonMatch = clean.match(/[:=,\[\s]ー([0-9０-９]+)/);
            if (chouonMatch) {
                issues.push(createIssue(
                    i + 1,
                    rawLine.indexOf('ー') + 1,
                    `全角の長音記号「ー」が使われています（マイナスのつもりではありませんか？）`,
                    `引き算やマイナスの数値には、半角マイナス「 - 」を使用してください`,
                    'error',
                    rawLine
                ));
            }

            // オブジェクト内のプロパティ行末尾にセミコロン（;）を書いてしまった場合
            if (depthBefore >= 1 && clean.endsWith(';') && !clean.startsWith('const ') && !clean.startsWith('let ') && !clean.startsWith('var ') && clean !== '};') {
                issues.push(createIssue(
                    i + 1,
                    rawLine.lastIndexOf(';') + 1,
                    `オブジェクトの設定項目の末尾にセミコロン（;）は使えません`,
                    `セミコロン「 ; 」ではなくカンマ「 , 」に書き換えてください`,
                    'error',
                    rawLine
                ));
            }

            // カラーコードのクォート忘れ (color: #00FF66 または配列内の #FFFF00)
            const unquotedHexProp = clean.match(/^[^\s:{}]+?\s*:\s*(#[0-9a-zA-Z]{1,10})\b/);
            const unquotedHexElem = clean.match(/^(#[0-9a-zA-Z]{1,10})\s*,?$/);
            if (unquotedHexProp || unquotedHexElem) {
                const hex = (unquotedHexProp || unquotedHexElem)[1];
                issues.push(createIssue(
                    i + 1,
                    rawLine.indexOf(hex) + 1,
                    `カラーコード「${hex}」がダブルクォート（" "）で囲まれていません`,
                    `色のコードは「 "${hex}" 」のように半角の「 " 」で囲んで指定してください`,
                    'error',
                    rawLine
                ));
                braceDepth += deltas.dBrace;
                bracketDepth += deltas.dBracket;
                continue;
            }

            // プロパティキーの検知と値チェック (depthBefore === 2 のセクション直下プロパティ)
            const propMatch = clean.match(/^([^\s:{}]+)\s*:\s*(.+?)\s*([,;]?)$/);
            if (propMatch && currentSection && KNOWN_CONFIG_SCHEMA[currentSection] && depthBefore === 2 && bracketBefore === 0) {
                const key = propMatch[1].replace(/^["']|["']$/g, '');
                const rawVal = propMatch[2].replace(/,\s*$/, '').trim();
                const knownKeys = KNOWN_CONFIG_SCHEMA[currentSection];

                if (rawVal.startsWith('[')) {
                    currentArrayPropKey = key;
                }

                // セクション内での重複キー検査 (sprites は直前の専用ブロックで記録済みのため除外)
                if (currentSection !== 'sprites') {
                    if (sectionPropKeys.has(key)) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(key) + 1),
                            `「${currentSection}.${key}」が重複して定義されています（行 ${sectionPropKeys.get(key)} にもあります）`,
                            `同じ項目が2つあると片方の設定が無視されます。1つだけ残して削除してください`,
                            'error',
                            rawLine
                        ));
                    } else {
                        sectionPropKeys.set(key, i + 1);
                    }
                }

                if (!knownKeys.includes(key)) {
                    let closest = null;
                    let minDistance = 999;
                    for (const known of knownKeys) {
                        const dist = levenshtein(key.toLowerCase(), known.toLowerCase());
                        if (dist < minDistance) {
                            minDistance = dist;
                            closest = known;
                        }
                    }

                    const isChanged = changedLines && changedLines.has(i + 1);
                    if (closest && minDistance <= 3) {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.indexOf(key) + 1,
                            `「${key}」という設定項目はありません（「${closest}」のスペルミスではありませんか？）`,
                            `「${currentSection}」には「${closest}」を指定してください（例: ${closest}: ...）`,
                            'error',
                            rawLine,
                            isChanged
                        ));
                    } else {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.indexOf(key) + 1,
                            `「${currentSection}」設定に「${key}」という項目はありません`,
                            `有効な設定項目は ${knownKeys.map(k => `「${k}」`).join('、')} です`,
                            'error',
                            rawLine,
                            isChanged
                        ));
                    }
                }

                const spec = CONFIG_PROPERTY_SPECS[`${currentSection}.${key}`];

                // 1) muzzle オブジェクト ({ col: 6, row: 0 }) の検証
                if (spec && spec.type === 'muzzle') {
                    if (!rawVal.startsWith('{')) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(rawVal) + 1),
                            `「player.muzzle」は「{ col: 6, row: 0 }」のようにオブジェクト形式で指定してください`,
                            `発射口の列（col）と行（row）を波括弧 { } の中に指定してください`,
                            'error',
                            rawLine
                        ));
                    } else if (rawVal.includes('}')) {
                        const inner = rawVal.slice(1, rawVal.lastIndexOf('}')).trim();
                        const pairs = inner ? inner.split(',') : [];
                        const muzzleKeys = new Set();
                        for (const p of pairs) {
                            const kv = p.trim();
                            if (!kv) continue;
                            const mKv = kv.match(/^([a-zA-Z0-9_$]+)\s*:\s*(.+)$/);
                            if (!mKv) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf(kv) + 1),
                                    `muzzle 内の記述「${kv}」が正しくありません`,
                                    `「{ col: 6, row: 0 }」のようにコロン（:）で数値を指定してください`,
                                    'error',
                                    rawLine
                                ));
                                continue;
                            }
                            const mk = mKv[1];
                            const mv = mKv[2].trim();
                            muzzleKeys.add(mk);
                            if (mk !== 'col' && mk !== 'row') {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf(mk) + 1),
                                    `muzzle 内に未知の項目「${mk}」があります（「col」または「row」のみ有効です）`,
                                    `「{ col: 6, row: 0 }」のように指定してください`,
                                    'error',
                                    rawLine
                                ));
                            } else if (!/^[+-]?\d+(\.\d+)?$/.test(mv) || Number(mv) < 0 || Number(mv) > 24) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf(mv) + 1),
                                    `muzzle.${mk} の値「${mv}」には 0〜24 の半角数値を指定してください`,
                                    `ドット絵の範囲内の列・行番号を数値で指定してください（例: col: 6, row: 0）`,
                                    'error',
                                    rawLine
                                ));
                            }
                        }
                        if (!muzzleKeys.has('col') || !muzzleKeys.has('row')) {
                            issues.push(createIssue(
                                i + 1,
                                Math.max(1, rawLine.indexOf(rawVal) + 1),
                                `player.muzzle には「col」と「row」の両方を指定してください`,
                                `「muzzle: { col: 6, row: 0 }」のように記述してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                }

                // 2) 配列型プロパティ (enemy.colors, enemy.scores) の型・要素検証
                if (spec && (spec.type === 'colorArray' || spec.type === 'numberArray')) {
                    if (!rawVal.startsWith('[')) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(rawVal) + 1),
                            `「${currentSection}.${key}」は角括弧「 [ ... ] 」を使った配列で指定してください`,
                            spec.type === 'colorArray'
                                ? `例: colors: [ "#FFFF00", "#00FFFF" ]`
                                : `例: scores: [ 30, 20, 20, 10, 10 ]`,
                            'error',
                            rawLine
                        ));
                    } else if (rawVal.includes(']')) {
                        const inner = rawVal.slice(1, rawVal.lastIndexOf(']')).trim();
                        if (!inner) {
                            issues.push(createIssue(
                                i + 1,
                                Math.max(1, rawLine.indexOf(rawVal) + 1),
                                `「${currentSection}.${key}」の配列が空です`,
                                `1つ以上の要素を指定してください`,
                                'error',
                                rawLine
                            ));
                        } else {
                            const elems = inner.split(',').map(s => s.trim()).filter(Boolean);
                            for (const el of elems) {
                                if (spec.type === 'colorArray') {
                                    const mStr = el.match(/^["']([^"']*)["']$/);
                                    if (!mStr || !isValidCssColorString(mStr[1])) {
                                        issues.push(createIssue(
                                            i + 1,
                                            Math.max(1, rawLine.indexOf(el) + 1),
                                            `enemy.colors の要素「${el}」は有効なカラーコード文字列ではありません`,
                                            `「"#FFFF00"」のようにダブルクォートで囲んだ16進数カラーコードを指定してください`,
                                            'error',
                                            rawLine
                                        ));
                                    }
                                } else if (spec.type === 'numberArray') {
                                    if (!/^[+-]?\d+(\.\d+)?$/.test(el) || Number(el) < 0) {
                                        issues.push(createIssue(
                                            i + 1,
                                            Math.max(1, rawLine.indexOf(el) + 1),
                                            `enemy.scores の要素「${el}」には 0 以上の数値を指定してください`,
                                            `文字列ではなく半角の数値（例: 30, 20, 10）を並べてください`,
                                            'error',
                                            rawLine
                                        ));
                                    }
                                }
                            }
                        }
                    }
                }

                // 3) スカラー値（数値・真偽値・文字列・色）の未クォート単語・スペルミス・型・範囲チェック
                if (rawVal && !rawVal.startsWith('{') && !rawVal.startsWith('[')) {
                    const isQuoted = (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
                        (rawVal.startsWith("'") && rawVal.endsWith("'")) ||
                        (rawVal.startsWith('`') && rawVal.endsWith('`'));
                    const normalizedNumStr = rawVal.replace(/_/g, '');
                    const isNumber = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(normalizedNumStr);
                    const isArithmeticExpr = !isNumber && /^[0-9+\-*/%().\s_]+$/.test(rawVal) && /\d/.test(rawVal);
                    const isBoolean = rawVal === 'true' || rawVal === 'false';
                    const isNullOrUndefined = rawVal === 'null' || rawVal === 'undefined' || rawVal === 'Infinity' || rawVal === '-Infinity';

                    if (!isQuoted && !isNumber && !isArithmeticExpr && !isBoolean && !isNullOrUndefined) {
                        const distTrue = levenshtein(rawVal.toLowerCase(), 'true');
                        const distFalse = levenshtein(rawVal.toLowerCase(), 'false');
                        if (distTrue <= 2 && rawVal !== 'true') {
                            issues.push(createIssue(
                                i + 1,
                                rawLine.lastIndexOf(rawVal) + 1,
                                `設定値「${rawVal}」は使えません（「true」のスペルミスではありませんか？）`,
                                `ONにする場合は半角小文字で「 true 」、OFFにする場合は「 false 」と入力してください`,
                                'error',
                                rawLine
                            ));
                        } else if (distFalse <= 2 && rawVal !== 'false') {
                            issues.push(createIssue(
                                i + 1,
                                rawLine.lastIndexOf(rawVal) + 1,
                                `設定値「${rawVal}」は使えません（「false」のスペルミスではありませんか？）`,
                                `OFFにする場合は半角小文字で「 false 」、ONにする場合は「 true 」と入力してください`,
                                'error',
                                rawLine
                            ));
                        } else if (/^[a-zA-Z0-9_$-]+$/.test(rawVal)) {
                            issues.push(createIssue(
                                i + 1,
                                rawLine.lastIndexOf(rawVal) + 1,
                                `文字の設定値「${rawVal}」がダブルクォート（" "）で囲まれていません`,
                                `文字を指定するときは「 "${rawVal}" 」のように半角の「 " 」で囲んでください`,
                                'error',
                                rawLine
                            ));
                        }
                    } else if (spec) {
                        // 期待される型との不一致チェック（例: speed: "5", speed: true, enabled: 123, color: 100 等）
                        if (spec.type === 'number') {
                            if (!isNumber && !isArithmeticExpr) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.lastIndexOf(rawVal) + 1),
                                    `「${currentSection}.${key}」には数値を指定してください（現在の値: ${rawVal}）`,
                                    isQuoted && /^[+-]?\d+(\.\d+)?$/.test(rawVal.slice(1, -1))
                                        ? `数値を指定するときはダブルクォート（" "）を外して「 ${rawVal.slice(1, -1)} 」と書いてください`
                                        : `半角の数値（例: ${key === 'speed' && currentSection === 'bullet' ? '-8' : '5'}）を入力してください`,
                                    'error',
                                    rawLine
                                ));
                            } else if (isNumber) {
                                const numVal = Number(normalizedNumStr);
                                if (spec.warnPositive && numVal >= 0) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `弾の速度（bullet.speed）が 0 以上（${rawVal}）になっているため、弾が上へ飛びません`,
                                        `上方向へ発射するには「 -8 」のようにマイナス（-）の数値を指定してください`,
                                        'warning',
                                        rawLine
                                    ));
                                } else if (currentSection === 'player' && key === 'speed' && numVal === 0) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `自機の速度（player.speed）が 0 になっているため自機が動きません`,
                                        `【STEP 3-1】の案内に従って「 5 」などの数値を入力して動かしてみましょう`,
                                        'warning',
                                        rawLine
                                    ));
                                } else if (currentSection === 'bullet' && key === 'speed' && numVal === 0) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `弾の速度（bullet.speed）が 0 になっているため弾が前に飛びません`,
                                        `【STEP 3-2】の案内に従って「 -8 」などの数値を入力して上へ飛ばしてみましょう`,
                                        'warning',
                                        rawLine
                                    ));
                                } else if (currentSection === 'player' && key === 'lives' && numVal === 0) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `残機（player.lives）が 0 に設定されています（オワタ式モード）`,
                                        `1回の被弾で即ゲームオーバーになります。難関チャレンジとしてそのまま遊ぶことができます！`,
                                        'warning',
                                        rawLine
                                    ));
                                } else if (spec.min !== undefined && numVal < spec.min) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `「${currentSection}.${key}」には ${spec.min} 以上の数値を指定してください（現在: ${rawVal}）`,
                                        `${spec.min} 未満の数値にするとゲームが正常に動作しません`,
                                        'error',
                                        rawLine
                                    ));
                                } else if (spec.max !== undefined && numVal > spec.max) {
                                    // 生徒がふざけて入力した極端に大きい数値は、エラーではなく警告（warning）として扱う
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `「${currentSection}.${key}」の値（${rawVal}）が非常に大きくなっています（推奨上限: ${spec.max}）`,
                                        `極端に大きな数値でもゲームは起動しますが、バランスが崩れたり表示・動作に影響が出る場合があります`,
                                        'warning',
                                        rawLine
                                    ));
                                }
                            }
                        } else if (spec.type === 'boolean') {
                            if (!isBoolean) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.lastIndexOf(rawVal) + 1),
                                    `「${currentSection}.${key}」には「true」または「false」を指定してください（現在の値: ${rawVal}）`,
                                    `クォート（" "）で囲まずに、半角小文字で「 true 」（ON）または「 false 」（OFF）と書いてください`,
                                    'error',
                                    rawLine
                                ));
                            }
                        } else if (spec.type === 'color') {
                            if (!isQuoted) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.lastIndexOf(rawVal) + 1),
                                    `「${currentSection}.${key}」には「"#00FF66"」のような色コード文字列を指定してください（現在の値: ${rawVal}）`,
                                    `カラーコードをダブルクォート（" "）で囲んで指定してください`,
                                    'error',
                                    rawLine
                                ));
                            } else {
                                const strVal = rawVal.slice(1, -1);
                                if (!isValidCssColorString(strVal)) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `色コード「${rawVal}」の形式が正しくありません`,
                                        `「"#00FF66"」のように「#」＋6桁（または3桁）の16進数（0〜9, A〜F）で指定してください`,
                                        'error',
                                        rawLine
                                    ));
                                }
                            }
                        } else if (spec.type === 'enum') {
                            if (!isQuoted) {
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.lastIndexOf(rawVal) + 1),
                                    `「${currentSection}.${key}」には文字列（${spec.values.map(v => `"${v}"`).join('、')}）を指定してください`,
                                    `ダブルクォート（" "）で囲んで指定してください`,
                                    'error',
                                    rawLine
                                ));
                            } else {
                                const strVal = rawVal.slice(1, -1);
                                if (!spec.values.includes(strVal)) {
                                    issues.push(createIssue(
                                        i + 1,
                                        rawLine.lastIndexOf(rawVal) + 1,
                                        `「${currentSection}.${key}」の設定値「${rawVal}」は無効です`,
                                        `${spec.values.map(v => `"${v}"`).join('、')} のいずれかを指定してください`,
                                        'error',
                                        rawLine
                                    ));
                                }
                            }
                        }
                    }
                }
            }

            // カンマ抜けチェック（次の有効行との関係を検査）
            let nextIndex = -1;
            for (let j = i + 1; j < lines.length; j++) {
                if (cleanLines[j]) {
                    nextIndex = j;
                    break;
                }
            }

            if (nextIndex !== -1) {
                const nextClean = cleanLines[nextIndex];
                const lastChar = clean.slice(-1);
                const nextIsProperty = /^[a-zA-Z_$][a-zA-Z0-9_$]*\s*:/.test(nextClean);
                const nextIsArrayItem = /^(".*"|'.*'|-?\d+(\.\d+)?)\s*,?$/.test(nextClean);

                // 1) プロパティ行の後ろに別のプロパティ行が続くのにカンマがない
                const isPropertyLine = /^[a-zA-Z_$][a-zA-Z0-9_$]*\s*:\s*.+$/.test(clean);
                if (isPropertyLine && lastChar !== ',' && lastChar !== '{' && lastChar !== '[' && lastChar !== '(') {
                    if (nextIsProperty) {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.length,
                            `行末のカンマ（,）が抜けています`,
                            `この行の末尾に「 , 」を追加してください（次の項目と区切るためにカンマが必要です）`,
                            'error',
                            rawLine
                        ));
                    }
                }

                // 2) オブジェクト閉じ「}」または配列閉じ「]」の後ろに次のプロパティが続くのにカンマがない
                if ((clean === '}' || clean === ']') && nextIsProperty) {
                    issues.push(createIssue(
                        i + 1,
                        rawLine.length,
                        `閉じ括弧「 ${clean} 」の後ろにカンマ（,）が抜けています`,
                        `「 ${clean}, 」のようにカンマを付けて、次の設定項目と区切ってください`,
                        'error',
                        rawLine
                    ));
                }

                // 3) 配列要素（文字列や数値）の後ろに次の配列要素が続くのにカンマがない
                const isArrayItemLine = /^(".*"|'.*'|-?\d+(\.\d+)?)$/.test(clean);
                if (isArrayItemLine && nextIsArrayItem) {
                    issues.push(createIssue(
                        i + 1,
                        rawLine.length,
                        `配列データの行末にカンマ（,）が抜けています`,
                        `この行の末尾に「 , 」を追加してください（データを並べるにはカンマで区切る必要があります）`,
                        'error',
                        rawLine
                    ));
                }
            }

            braceDepth = Math.max(0, braceDepth + deltas.dBrace);
            bracketDepth = Math.max(0, bracketDepth + deltas.dBracket);
            if (braceDepth < 2) {
                currentSection = null;
                currentSpriteKey = null;
                currentArrayPropKey = null;
            }
            if (bracketDepth === 0) {
                currentSpriteKey = null;
                currentArrayPropKey = null;
            }
        }

        // 必須セクションおよび各セクション内の必須プロパティが消されていないか確認
        if (hasGameConfigDecl && seenTopSections.size > 0) {
            for (const reqSec of REQUIRED_CONFIG_SECTIONS) {
                if (!seenTopSections.has(reqSec)) {
                    let alreadyReportedTypo = false;
                    for (const foundSec of seenTopSections.keys()) {
                        if (!KNOWN_CONFIG_SCHEMA[foundSec] && levenshtein(foundSec.toLowerCase(), reqSec.toLowerCase()) <= 3) {
                            alreadyReportedTypo = true;
                            break;
                        }
                    }
                    if (!alreadyReportedTypo) {
                        issues.push(createIssue(
                            1,
                            1,
                            `config.js 内に必須の設定カテゴリ「${reqSec}: { ... }」がありません`,
                            `「${reqSec}」セクションを誤って削除またはコメントアウトしていないか確認してください`,
                            'error',
                            lines[0] || ''
                        ));
                    }
                } else {
                    const reqProps = REQUIRED_CONFIG_PROPERTIES[reqSec] || [];
                    const foundProps = allSectionPropKeys.get(reqSec) || new Map();
                    const secLine = seenTopSections.get(reqSec) || 1;
                    const knownSchemaKeys = KNOWN_CONFIG_SCHEMA[reqSec] || [];
                    for (const reqProp of reqProps) {
                        if (reqSec === 'ufo' && reqProp === 'bonusScore' && foundProps.has('score')) continue;
                        if (!foundProps.has(reqProp)) {
                            let alreadyTypo = false;
                            for (const fk of foundProps.keys()) {
                                if (!knownSchemaKeys.includes(fk) && levenshtein(fk.toLowerCase(), reqProp.toLowerCase()) <= 3) {
                                    alreadyTypo = true;
                                    break;
                                }
                            }
                            if (!alreadyTypo) {
                                issues.push(createIssue(
                                    secLine,
                                    1,
                                    `「${reqSec}」セクション内に必須の設定項目「${reqProp}」がありません`,
                                    `「${reqSec}.${reqProp}」の行を誤って削除またはコメントアウトしていないか確認してください`,
                                    'error',
                                    lines[secLine - 1] || ''
                                ));
                            }
                        }
                    }
                }
            }
        }

        return issues;
    }

    /**
     * コード断片の未閉じ括弧を自動補完する文字列を返す（行番号特定用）
     */
    function getAutoCloseBrackets(code) {
        const stack = [];
        let inBlockComment = false;
        let inString = null;

        for (let i = 0; i < code.length; i++) {
            const ch = code[i];
            const next = code[i + 1];

            if (inBlockComment) {
                if (ch === '*' && next === '/') {
                    inBlockComment = false;
                    i++;
                }
                continue;
            }
            if (inString) {
                if (ch === '\\') {
                    i++;
                } else if (ch === inString) {
                    inString = null;
                }
                continue;
            }
            if (ch === '/' && next === '/') {
                while (i < code.length && code[i] !== '\n') i++;
                continue;
            }
            if (ch === '/' && next === '*') {
                inBlockComment = true;
                i++;
                continue;
            }
            if (ch === '"' || ch === "'" || ch === '`') {
                inString = ch;
                continue;
            }
            if (ch === '{') stack.push('}');
            else if (ch === '[') stack.push(']');
            else if (ch === '(') stack.push(')');
            else if (ch === '}' || ch === ']' || ch === ')') {
                if (stack.length > 0 && stack[stack.length - 1] === ch) {
                    stack.pop();
                }
            }
        }
        return stack.reverse().join('');
    }

    /**
     * 5. JS構文解析＆正確なエラー行特定
     */
    function checkJavaScriptNativeSyntax(code, changedLines, isConfig) {
        try {
            new Function(code);
        } catch (err) {
            const rawMsg = err.message || '';
            const lines = code.split('\n');

            let userMessage = 'JavaScriptの構文エラーがあります';
            let userHint = '直前の行のカンマ（,）や括弧の閉じ忘れを確認してください';

            if (rawMsg.includes('Unexpected token')) {
                if (rawMsg.includes("','")) {
                    userMessage = '不要なカンマ（,）があるか、記号の使い方が間違っています';
                    userHint = '余分なカンマを消すか、カンマの前の値を確認してください';
                } else if (rawMsg.includes("'}'")) {
                    userMessage = '波括弧「 } 」の位置が不正か、直前の行に値がありません';
                    userHint = '直前の行でコロンの後に値が抜けているか、余分な閉じ括弧がないか確認してください';
                } else if (rawMsg.includes("']'")) {
                    userMessage = '角括弧「 ] 」の位置が不正です';
                    userHint = '配列内のカンマや閉じ括弧の位置を確認してください';
                } else if (rawMsg.includes("':'")) {
                    userMessage = 'コロン（:）の位置が不正です';
                    userHint = '前の行のカンマ抜けや、波括弧「 { } 」の閉じ忘れがないか確認してください';
                } else {
                    userMessage = `記号または単語の使い方が不正です（${rawMsg}）`;
                    userHint = '綴りミスや記号の位置を確認してください';
                }
            } else if (rawMsg.includes('Unexpected identifier')) {
                userMessage = 'カンマ（,）が抜けているか、文字が「" "」で囲まれていません';
                userHint = '前の行の末尾にカンマ「 , 」があるか、または文字列を「 " " 」で囲んでいるか確認してください';
            } else if (rawMsg.includes('Unexpected number')) {
                userMessage = '数値の位置が不正です';
                userHint = '前の行の末尾にカンマ「 , 」があるか、数値の前にコロン「 : 」があるか確認してください';
            } else if (rawMsg.includes('Unexpected string')) {
                userMessage = '文字列の位置が不正です（前の行のカンマ抜けの可能性があります）';
                userHint = '直前の行の末尾にカンマ「 , 」が抜けていないか確認してください';
            } else if (rawMsg.includes('Unexpected end of input')) {
                userMessage = 'コードが途中で終わっています（括弧やクォート、コメントが閉じられていません）';
                userHint = 'ファイル全体の「 { } 」「 [ ] 」や「 /* ... */ 」のペアがすべて閉じているか確認してください';
            } else if (rawMsg.includes('Invalid or unexpected token') || rawMsg.includes('Private field')) {
                userMessage = '使えない記号があるか、カラーコード等が「" "」で囲まれていません';
                userHint = '色コード（"#00FF66" など）を「 " " 」で囲んでいるか、全角文字がないか確認してください';
            }

            let errorLine = findSyntaxErrorLine(lines, changedLines);
            if (changedLines && changedLines.size > 0) {
                for (const line of changedLines) {
                    if (Math.abs(line - errorLine) <= 2) {
                        errorLine = line;
                        userHint += `（あなたが編集した 行 ${line} 付近を確認してください）`;
                        break;
                    }
                }
            }

            return [createIssue(
                errorLine,
                1,
                userMessage,
                userHint,
                'error',
                lines[errorLine - 1] || '',
                changedLines ? changedLines.has(errorLine) : false
            )];
        }

        // config.js の場合は実際に評価して ReferenceError（未定義の単語・クォート忘れ等）や構造破壊も捕捉する
        if (isConfig) {
            const lines = code.split('\n');
            try {
                const cfg = new Function(code + '\n; return typeof GameConfig !== "undefined" ? GameConfig : null;')();
                if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
                    return [createIssue(
                        1,
                        1,
                        'GameConfig の定義が見つかりません',
                        '「const GameConfig = { ... };」の名前を消していないか確認してください',
                        'error',
                        lines[0] || '',
                        false
                    )];
                }
                // 実行時オブジェクトの深い整合性検証（複数行にわたる破壊や特殊構文によるスキーマすり抜けも完全に捕捉）
                const runtimeIssues = [];
                if (cfg.enemy && typeof cfg.enemy === 'object') {
                    for (const arrProp of ['colors', 'scores']) {
                        const arrVal = cfg.enemy[arrProp];
                        if (!Array.isArray(arrVal) || arrVal.length === 0) {
                            let arrLine = 1;
                            for (let idx = 0; idx < lines.length; idx++) {
                                if (new RegExp(`\\b${arrProp}\\s*:`).test(lines[idx])) { arrLine = idx + 1; break; }
                            }
                            runtimeIssues.push(createIssue(
                                arrLine,
                                1,
                                `「enemy.${arrProp}」の配列が空か、正しく設定されていません`,
                                arrProp === 'colors'
                                    ? `colors: [ "#FFFF00", "#00FFFF" ] のように1つ以上の色コードを指定してください`
                                    : `scores: [ 30, 20, 10 ] のように1つ以上の数値を指定してください`,
                                'error',
                                lines[arrLine - 1] || ''
                            ));
                        }
                    }
                }
                if (cfg.sprites && typeof cfg.sprites === 'object') {
                    for (const spKey of KNOWN_CONFIG_SCHEMA.sprites) {
                        const spVal = cfg.sprites[spKey];
                        let spLine = 1;
                        for (let idx = 0; idx < lines.length; idx++) {
                            if (new RegExp(`\\b${spKey}\\s*:`).test(lines[idx])) { spLine = idx + 1; break; }
                        }
                        if (!Array.isArray(spVal) || spVal.length === 0) {
                            runtimeIssues.push(createIssue(
                                spLine,
                                1,
                                `sprites.${spKey} のドット絵配列が空か、削除されています`,
                                `「${spKey}: [ "001100...", ... ]」のように1行以上のドット絵データを設定してください`,
                                'error',
                                lines[spLine - 1] || ''
                            ));
                        } else {
                            const hasAnyOne = spVal.some(row => typeof row === 'string' && row.includes('1'));
                            if (!hasAnyOne) {
                                runtimeIssues.push(createIssue(
                                    spLine,
                                    1,
                                    `ドット絵（sprites.${spKey}）がすべて「0」（透明）になっているため画面に表示されません`,
                                    `少なくとも1箇所以上に「1」（色あり）を含めてキャラクターの形を作ってください`,
                                    'error',
                                    lines[spLine - 1] || ''
                                ));
                            }
                        }
                    }
                }
                if (runtimeIssues.length > 0) return runtimeIssues;
            } catch (runtimeErr) {
                const msg = runtimeErr.message || '';
                const notDefinedMatch = msg.match(/^(.+?) is not defined$/);
                if (notDefinedMatch) {
                    const badWord = notDefinedMatch[1];
                    let foundLine = 1;
                    const wordRegex = new RegExp(`\\b${badWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
                    for (let i = 0; i < lines.length; i++) {
                        const clean = stripLineComment(lines[i]);
                        if (wordRegex.test(clean)) {
                            foundLine = i + 1;
                            break;
                        }
                    }
                    return [createIssue(
                        foundLine,
                        1,
                        `「${badWord}」という設定値はそのままでは使えません`,
                        `文字列なら「 "${badWord}" 」のように半角の「 " 」で囲み、ON/OFFなら「 true 」「 false 」と入力してください`,
                        'error',
                        lines[foundLine - 1] || '',
                        changedLines ? changedLines.has(foundLine) : false
                    )];
                }
                return [createIssue(
                    1,
                    1,
                    `config.js の実行時にエラーが発生しました（${msg}）`,
                    `設定値の記述形式が正しいか確認してください`,
                    'error',
                    lines[0] || '',
                    false
                )];
            }
        }

        return [];
    }

    function findSyntaxErrorLine(lines, changedLines) {
        let startLine = 1;
        if (changedLines && changedLines.size > 0) {
            const minChanged = Math.min(...changedLines);
            if (minChanged > 5) {
                const preCode = lines.slice(0, minChanged - 2).join('\n');
                try {
                    new Function(preCode + '\n' + getAutoCloseBrackets(preCode));
                    startLine = minChanged - 1;
                } catch (_e) {
                    startLine = 1;
                }
            }
        }

        for (let i = startLine; i <= lines.length; i++) {
            const rawLine = lines[i - 1];
            const trimmed = stripLineComment(rawLine).trim();
            if (!trimmed || /[+\-*/&|=?:,(.$]$/.test(trimmed)) continue;

            const subCode = lines.slice(0, i).join('\n');
            const autoClose = getAutoCloseBrackets(subCode);
            try {
                new Function(subCode + '\n' + autoClose);
            } catch (e) {
                const msg = e.message || '';
                if (!msg.includes('Unexpected end of input') &&
                    !msg.includes('Missing catch or finally after try')) {
                    if (i > 1 && (msg.includes('Unexpected identifier') || msg.includes('Unexpected string') || msg.includes('Unexpected number'))) {
                        const prevClean = stripLineComment(lines[i - 2]).trim();
                        if (prevClean && !prevClean.endsWith(',') && !prevClean.endsWith('{') && !prevClean.endsWith('[') && !prevClean.endsWith(';') && !prevClean.endsWith('(')) {
                            return i - 1;
                        }
                    }
                    return i;
                }
            }
        }
        if (changedLines && changedLines.size > 0) {
            return Math.max(...changedLines);
        }
        return lines.length;
    }

    const CSS_COLOR_ONLY_PROPERTIES = new Set([
        'color', 'background-color', 'border-color', 'border-top-color', 'border-right-color',
        'border-bottom-color', 'border-left-color', 'outline-color', 'fill', 'stroke',
        'caret-color', 'accent-color', 'text-decoration-color', 'column-rule-color'
    ]);

    const CSS_NUMERIC_OR_LENGTH_PROPERTIES = new Set([
        'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height',
        'top', 'right', 'bottom', 'left', 'inset',
        'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
        'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
        'gap', 'row-gap', 'column-gap', 'grid-gap',
        'border-width', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
        'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
        'font-size', 'letter-spacing', 'word-spacing', 'line-height',
        'z-index', 'opacity', 'flex-grow', 'flex-shrink', 'order', 'outline-width', 'outline-offset'
    ]);

    const CSS_UNITLESS_NUMERIC_PROPERTIES = new Set([
        'z-index', 'opacity', 'flex-grow', 'flex-shrink', 'order'
    ]);

    const CSS_ALLOWED_LENGTH_KEYWORDS = new Set([
        'auto', 'none', 'normal', 'inherit', 'initial', 'unset', 'revert',
        'fit-content', 'max-content', 'min-content',
        'thin', 'medium', 'thick',
        'xx-small', 'x-small', 'small', 'large', 'x-large', 'xx-large', 'xxx-large', 'smaller', 'larger'
    ]);

    const VALID_CSS_AT_RULES = new Set([
        'media', 'keyframes', '-webkit-keyframes', '-moz-keyframes',
        'import', 'charset', 'supports', 'font-face', 'layer', 'container', 'page', 'property', 'namespace'
    ]);

    const CSS_STRING_ALLOWED_PROPERTIES = new Set([
        'font-family', 'font', 'content', 'quotes', 'grid-template-areas', 'grid-template', 'list-style-type', 'counter-reset', 'counter-increment'
    ]);

    const VALID_CSS_BORDER_STYLES = new Set([
        'none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset'
    ]);

    const CSS_BORDER_SHORTHAND_PROPERTIES = new Set([
        'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'outline', 'column-rule'
    ]);

    const VALID_CSS_BACKGROUND_KEYWORDS = new Set([
        'none', 'transparent', 'currentcolor', 'repeat', 'repeat-x', 'repeat-y', 'no-repeat', 'space', 'round',
        'scroll', 'fixed', 'local', 'center', 'top', 'bottom', 'left', 'right', 'cover', 'contain', 'auto',
        'border-box', 'padding-box', 'content-box', 'text'
    ]);

    // 有効なCSS総称フォントファミリー名 (Generic Font Families)
    const CSS_GENERIC_FONT_FAMILIES = new Set([
        'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
        'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong'
    ]);

    // 代表的な既知フォント名（OS標準・Web標準フォント）
    const KNOWN_COMMON_FONT_FAMILIES = new Set([
        '-apple-system', 'blinkmacsystemfont', 'roboto', 'helvetica', 'arial', 'verdana', 'tahoma',
        'trebuchet ms', 'times new roman', 'georgia', 'garamond', 'courier new', 'consolas', 'monaco',
        'menlo', 'lucida console', 'meiryo', 'yu gothic', 'yu mincho', 'hiragino sans',
        'hiragino kaku gothic pron', 'hiragino mincho pron', 'noto sans', 'noto sans jp',
        'noto serif', 'noto serif jp', 'ms gothic', 'ms pgothic', 'ms mincho', 'ms pmincho',
        'segoe ui', 'sf pro', 'sf mono', 'impact', 'comic sans ms', 'courier', 'lucida grande',
        'geneva', 'optima', 'palatino', 'century gothic', 'franklin gothic medium', 'futura'
    ]);

    /**
     * font-family プロパティの値を詳細検証する
     * （カンマ抜け、末尾カンマ、連続カンマ、空白フォント名のクォート漏れ、総称フォント名タイポ、無効な文字・値を検出）
     */
    function validateFontFamily(valStr, lineNum, rawLine, issues) {
        const clean = valStr.replace(/!important\s*$/i, '').trim();
        if (!clean) {
            issues.push(createIssue(
                lineNum,
                Math.max(1, rawLine.indexOf('font-family') + 1),
                `CSSプロパティ「font-family」の値が入力されていません`,
                `「font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;」のようにフォント名を指定してください`,
                'error',
                rawLine
            ));
            return;
        }

        if (clean === ',' || /^,+$/.test(clean)) {
            issues.push(createIssue(
                lineNum,
                Math.max(1, rawLine.indexOf(',') + 1),
                `CSSプロパティ「font-family」の値がカンマ（,）のみになっています`,
                `フォント名または総称フォント名（例: sans-serif）を指定してください`,
                'error',
                rawLine
            ));
            return;
        }

        if (clean.startsWith(',')) {
            issues.push(createIssue(
                lineNum,
                Math.max(1, rawLine.indexOf(',') + 1),
                `font-family の先頭に余分なカンマ（,）があります`,
                `先頭のカンマを削除してください`,
                'error',
                rawLine
            ));
            return;
        }

        if (clean.endsWith(',')) {
            issues.push(createIssue(
                lineNum,
                Math.max(1, rawLine.lastIndexOf(',') + 1),
                `font-family の末尾に余分なカンマ（,）があります`,
                `末尾に続くフォント名を指定するか、不要なカンマを削除してください`,
                'error',
                rawLine
            ));
            return;
        }

        if (clean.includes(',,')) {
            issues.push(createIssue(
                lineNum,
                Math.max(1, rawLine.indexOf(',,') + 1),
                `font-family にカンマが2つ連続しています（,,）`,
                `カンマは1つ（,）にしてください`,
                'error',
                rawLine
            ));
            return;
        }

        // クォートおよび関数括弧（var(...)等）を考慮してカンマでトークン分割
        const tokens = [];
        let curTok = '';
        let inQ = null;
        let parenDepth = 0;
        for (let i = 0; i < clean.length; i++) {
            const ch = clean[i];
            if (inQ) {
                curTok += ch;
                if (ch === inQ) inQ = null;
            } else {
                if (ch === '"' || ch === "'") {
                    inQ = ch;
                    curTok += ch;
                } else if (ch === '(') {
                    parenDepth++;
                    curTok += ch;
                } else if (ch === ')') {
                    if (parenDepth > 0) parenDepth--;
                    curTok += ch;
                } else if (ch === ',' && parenDepth === 0) {
                    tokens.push(curTok.trim());
                    curTok = '';
                } else {
                    curTok += ch;
                }
            }
        }
        tokens.push(curTok.trim());

        let hasGenericOrValid = false;
        const placeholderWords = new Set(['hoge', 'hogehoge', 'fuga', 'piyo', 'test', 'foo', 'bar', 'baz', 'asdf', 'abc', 'xyz']);

        for (let t = 0; t < tokens.length; t++) {
            const rawTok = tokens[t];
            if (!rawTok) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf('font-family') + 1),
                    `font-family のカンマの間にフォント名が指定されていません`,
                    `フォント名を指定するか、余分なカンマを削除してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            const isQuoted = (rawTok.startsWith('"') && rawTok.endsWith('"')) || (rawTok.startsWith("'") && rawTok.endsWith("'"));
            const unquoted = isQuoted ? rawTok.slice(1, -1).trim() : rawTok.trim();
            const unquotedLow = unquoted.toLowerCase();

            if (isQuoted && !unquoted) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `空のフォント名「""」が指定されています`,
                    `具体的なフォント名（例: "Segoe UI"）を指定してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            // CSS変数・関数 (var(--font-ui), var(--font-code, ...) 等) は有効なフォント定義として許容
            if (/^var\s*\(/i.test(unquoted)) {
                hasGenericOrValid = true;
                continue;
            }

            // クォートなしで空白を含んでいる場合 (例: Segoe UI, Hiragino Sans)
            if (!isQuoted && /\s+/.test(unquoted)) {
                const parts = unquoted.split(/\s+/);
                const lastPartLow = parts[parts.length - 1].toLowerCase();
                if (CSS_GENERIC_FONT_FAMILIES.has(lastPartLow) || KNOWN_COMMON_FONT_FAMILIES.has(lastPartLow)) {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.indexOf(rawTok) + 1),
                        `フォント名の間をカンマ（,）で区切っていません（「${unquoted}」）`,
                        `「${parts.slice(0, -1).join(' ')}, ${parts[parts.length - 1]}」のようにカンマ（,）で区切ってください`,
                        'error',
                        rawLine
                    ));
                    continue;
                } else {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.indexOf(rawTok) + 1),
                        `空白を含むフォント名「${unquoted}」はダブルクォートで囲む必要があります`,
                        `「"${unquoted}"」のようにダブルクォート（"）で囲んでください`,
                        'error',
                        rawLine
                    ));
                    continue;
                }
            }

            // 数値のみ、または単位付き数値（123, 16px 等）
            if (/^[-+]?\d+(?:\.\d+)?(?:[a-zA-Z%]+)?$/.test(unquoted)) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `フォント名に数値またはサイズ「${unquoted}」を指定することはできません`,
                    `フォントサイズは font-size プロパティで指定し、font-family にはフォント名（sans-serif など）を指定してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            // CSS色名やプロパティキーワードなどの無関係な単語
            if (VALID_CSS_COLOR_NAMES.has(unquotedLow) && !isQuoted) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `「${unquoted}」はフォント名ではなく色名です`,
                    `font-family には正しいフォント名または総称フォント名（sans-serif, serif 等）を指定してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            // CSSグローバルキーワード (inherit, initial, unset)
            if (CSS_GLOBAL_KEYWORDS.has(unquotedLow)) {
                if (tokens.length > 1) {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.indexOf(rawTok) + 1),
                        `CSSキーワード「${unquoted}」は他のフォント名と併用することはできません`,
                        `「${unquoted}」を単独で指定するか、フォント名リストから削除してください`,
                        'error',
                        rawLine
                    ));
                }
                hasGenericOrValid = true;
                continue;
            }

            // 総称フォントファミリー名の検証・タイポ検知
            if (CSS_GENERIC_FONT_FAMILIES.has(unquotedLow)) {
                if (isQuoted) {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.indexOf(rawTok) + 1),
                        `総称フォント名「${unquoted}」にクォート（${rawTok[0]}）は付けません`,
                        `クォートを外して「${unquoted}」と記述してください`,
                        'error',
                        rawLine
                    ));
                }
                hasGenericOrValid = true;
                continue;
            }

            // 総称フォントファミリーのタイポ検知 (san-serif, sans-serf, monospac 等)
            const closestGeneric = findClosestInCollection(unquotedLow, CSS_GENERIC_FONT_FAMILIES, 2);
            if (closestGeneric) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `総称フォント名「${unquoted}」は「${closestGeneric}」のスペルミスです`,
                    `「${closestGeneric}」に修正してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            // 既知フォント名かどうかの確認
            if (KNOWN_COMMON_FONT_FAMILIES.has(unquotedLow)) {
                hasGenericOrValid = true;
                continue;
            }

            // 既知フォント名のタイポ検知（例: -aple-system, BlinkMacSystem, Robotoo 等）
            const closestKnown = findClosestInCollection(unquotedLow, KNOWN_COMMON_FONT_FAMILIES, 2);
            if (closestKnown) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `フォント名「${unquoted}」は「${closestKnown}」のスペルミスではありませんか？`,
                    `「${closestKnown}」に修正するか、正しいフォント名を確認してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            // プレースホルダー単語（hoge, test, asdf 等）
            if (placeholderWords.has(unquotedLow)) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `フォント名「${unquoted}」は有効なフォント名ではありません`,
                    `正しいフォント名（例: -apple-system, "Segoe UI", Roboto）または総称フォント名（sans-serif, serif, monospace）を指定してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            if (!/^[a-zA-Z_一-龠ぁ-んァ-ヶ][a-zA-Z0-9_\s一-龠ぁ-んァ-ヶ-]*$/.test(unquoted)) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(rawTok) + 1),
                    `フォント名「${unquoted}」に不正な記号が含まれています`,
                    `有効なフォント名を入力してください`,
                    'error',
                    rawLine
                ));
                continue;
            }

            // その他のカスタムフォント名は許容
            hasGenericOrValid = true;
        }

        // 全体として有効な総称フォント名または既知フォントが1つも含まれていない場合
        if (!hasGenericOrValid && tokens.length > 0) {
            issues.push(createIssue(
                lineNum,
                Math.max(1, rawLine.indexOf('font-family') + 1),
                `CSSプロパティ「font-family」に有効なフォント名が指定されていません`,
                `末尾に総称フォント名（例: sans-serif）を含めたフォントリストを指定してください（例: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;）`,
                'error',
                rawLine
            ));
        }
    }

    /**
     * CSSのプロパティ値を検証するヘルパー（値キーワードのタイポ、不正なカラーコード、不正な単位、型違反を検出）
     */
    function validateCssPropertyValue(propName, valStr, lineNum, rawLine, issues) {
        if (!propName || !valStr) return;
        const lowProp = propName.toLowerCase();

        // font-family の詳細検証
        if (lowProp === 'font-family') {
            validateFontFamily(valStr, lineNum, rawLine, issues);
            return;
        }

        // !important を除去して評価
        const cleanVal = valStr.replace(/!important\s*$/i, '').trim();
        if (!cleanVal) return;

        // 0. 文字列リテラルを取らないCSSプロパティでダブルクォート・シングルクォートが使われた場合 (例: color: "#00ffff";)
        if (!CSS_STRING_ALLOWED_PROPERTIES.has(lowProp) && !lowProp.startsWith('--')) {
            const withoutUrl = cleanVal.replace(/url\([^)]*\)/gi, '');
            const quoteMatch = withoutUrl.match(/(["'])([^"']*)\1/);
            if (quoteMatch) {
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(quoteMatch[0]) + 1),
                    `CSSの「${lowProp}」の値「${quoteMatch[0]}」にクォート（${quoteMatch[1]}）は不要です`,
                    `CSSでは「${lowProp}: ${quoteMatch[2]};」のようにクォート（" "）を外して指定してください`,
                    'error',
                    rawLine
                ));
                return;
            }
        }

        // 1. カラーコード (#...) の検証
        const hexMatches = cleanVal.match(/#[0-9a-zA-Z]+/g);
        if (hexMatches) {
            for (const hexToken of hexMatches) {
                const digits = hexToken.slice(1);
                if (!/^[0-9a-fA-F]+$/.test(digits) || (digits.length !== 3 && digits.length !== 4 && digits.length !== 6 && digits.length !== 8)) {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.indexOf(hexToken) + 1),
                        `CSSカラーコード「${hexToken}」の形式が正しくありません`,
                        `「#ffffff」（6桁）または「#fff」（3桁）のように16進数（0〜9, a〜f）で指定してください`,
                        'error',
                        rawLine
                    ));
                }
            }
        }

        // 1.5 先頭の「#」が抜けた16進数カラーコード（例: 00ffff, ffff00, 080d1a 等）の事前検知
        const withoutFuncsAndStrings = cleanVal
            .replace(/"[^"]*"|'[^']*'/g, ' ')
            .replace(/url\([^)]*\)/gi, ' ')
            .replace(/[a-zA-Z_-]+\([^)]*\)/g, ' ');
        const bareTokens = withoutFuncsAndStrings.split(/[\s,/]+/).filter(Boolean);
        let foundUnhashedHex = false;
        const canContainColor = CSS_COLOR_ONLY_PROPERTIES.has(lowProp) ||
            CSS_BORDER_SHORTHAND_PROPERTIES.has(lowProp) ||
            lowProp === 'background' ||
            lowProp === 'box-shadow' ||
            lowProp === 'text-shadow' ||
            lowProp.startsWith('--');
        if (canContainColor) {
            for (const bTok of bareTokens) {
                if (bTok.startsWith('#')) continue;
                const bLow = bTok.toLowerCase();
                // 3桁・6桁・8桁の16進数で、英字(a-f)と数字の両方を含むか、6桁のa-fのみ（ffff00, 00ffff, ff00aa, ffffff 等）
                // ※ 100s, 200ms, 100dpcm 等の正当な数値+単位は除外
                const numUnitCheck = bLow.match(/^(-?\d+(?:\.\d+)?)([a-z%]+)$/);
                if (numUnitCheck && VALID_CSS_UNITS.has(numUnitCheck[2])) continue;
                if (/^[0-9a-f]{6}$/i.test(bTok) && (/[a-f]/i.test(bTok) || CSS_COLOR_ONLY_PROPERTIES.has(lowProp) || lowProp === 'background')) {
                    if (!VALID_CSS_COLOR_NAMES.has(bLow)) {
                        issues.push(createIssue(
                            lineNum,
                            Math.max(1, rawLine.lastIndexOf(bTok) + 1),
                            `カラーコード「${bTok}」の先頭に「#」がありません`,
                            `「#${bTok}」のように先頭に半角の「 # 」を付けて指定してください`,
                            'error',
                            rawLine
                        ));
                        foundUnhashedHex = true;
                    }
                } else if (/^[0-9a-f]{3}$/i.test(bTok) && /[0-9]/.test(bTok) && /[a-f]/i.test(bTok)) {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.lastIndexOf(bTok) + 1),
                        `カラーコード「${bTok}」の先頭に「#」がありません`,
                        `「#${bTok}」のように先頭に半角の「 # 」を付けて指定してください`,
                        'error',
                        rawLine
                    ));
                    foundUnhashedHex = true;
                }
            }
        }
        if (foundUnhashedHex) return;

        // 2. 数値＋単位の検証（文字列や #hex や関数名を除外）
        const withoutStringsAndHex = cleanVal
            .replace(/"[^"]*"|'[^']*'/g, '')
            .replace(/#[0-9a-zA-Z]+/g, '')
            .replace(/url\([^)]*\)/gi, '');
        const unitRegex = /(?:^|[\s,(+\-*/])(-?\d+(?:\.\d+)?)([a-zA-Z%]+)/g;
        let uMatch;
        while ((uMatch = unitRegex.exec(withoutStringsAndHex)) !== null) {
            const unit = uMatch[2].toLowerCase();
            // 2d / 3d などの識別子誤認を避けるため数値直後の単位のみ検査
            if (!VALID_CSS_UNITS.has(unit)) {
                const closestUnit = findClosestInCollection(unit, VALID_CSS_UNITS, 2);
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.indexOf(uMatch[1] + uMatch[2]) + 1),
                    `CSSの単位「${uMatch[2]}」は正しくありません（${uMatch[1]}${uMatch[2]}）`,
                    closestUnit
                        ? `「${uMatch[1]}${closestUnit}」のスペルミスではありませんか？（px, %, em, rem, vh, vw, s など）`
                        : `有効な単位（px, %, em, rem, vh, vw, s, ms, deg など）を指定してください`,
                    'error',
                    rawLine
                ));
            } else if (CSS_UNITLESS_NUMERIC_PROPERTIES.has(lowProp)) {
                // opacity は % のみ許容、z-index / flex-grow / flex-shrink / order は単位不可
                if (!(lowProp === 'opacity' && unit === '%')) {
                    issues.push(createIssue(
                        lineNum,
                        Math.max(1, rawLine.indexOf(uMatch[1] + uMatch[2]) + 1),
                        `CSSプロパティ「${lowProp}」には単位「${uMatch[2]}」を付けることはできません`,
                        `「${lowProp}: ${uMatch[1]};」のように単位なしの数値のみで指定してください`,
                        'error',
                        rawLine
                    ));
                }
            }
        }

        // 3. 固定キーワード値を持つプロパティの値タイポ検証 (position: relativ, display: flx 等)
        const allowedKeywords = CSS_PROPERTY_VALUE_KEYWORDS[lowProp];
        if (allowedKeywords && !cleanVal.includes('(') && !cleanVal.startsWith('--')) {
            const valLow = cleanVal.toLowerCase();
            if (!CSS_GLOBAL_KEYWORDS.has(valLow) && !allowedKeywords.map(k => k.toLowerCase()).includes(valLow)) {
                const closestKw = findClosestInCollection(valLow, allowedKeywords, 3);
                const hint = closestKw
                    ? `「${closestKw}」のスペルミスではありませんか？（例: ${lowProp}: ${closestKw};）`
                    : `「${lowProp}」には ${allowedKeywords.slice(0, 6).map(k => `「${k}」`).join('、')} などを指定してください`;
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.lastIndexOf(cleanVal) + 1),
                    `CSSプロパティ「${lowProp}」の値「${cleanVal}」は正しくありません`,
                    hint,
                    'error',
                    rawLine
                ));
                return;
            }
        }

        // 4. 色専用プロパティ (color, background-color, border-color 等) の値検証
        if (CSS_COLOR_ONLY_PROPERTIES.has(lowProp) && !cleanVal.includes('var(')) {
            const valLow = cleanVal.toLowerCase();
            if (!CSS_GLOBAL_KEYWORDS.has(valLow) && valLow !== 'currentcolor' && valLow !== 'transparent' && valLow !== 'none') {
                if (!cleanVal.startsWith('#') && !isValidCssColorString(cleanVal)) {
                    if (/^[0-9a-fA-F]{3,8}$/.test(cleanVal)) {
                        issues.push(createIssue(
                            lineNum,
                            Math.max(1, rawLine.lastIndexOf(cleanVal) + 1),
                            `カラーコード「${cleanVal}」の先頭に「#」がありません`,
                            `「#${cleanVal}」のように先頭に半角の「 # 」を付けてください`,
                            'error',
                            rawLine
                        ));
                    } else {
                        const closestColor = findClosestInCollection(valLow, VALID_CSS_COLOR_NAMES, 2);
                        issues.push(createIssue(
                            lineNum,
                            Math.max(1, rawLine.lastIndexOf(cleanVal) + 1),
                            `CSSプロパティ「${lowProp}」の色指定「${cleanVal}」は正しくありません`,
                            closestColor
                                ? `「${closestColor}」のスペルミスではありませんか？または「#ffffff」のようなカラーコードで指定してください`
                                : `「#00f0ff」のようなカラーコード、または正しい色名（red, white, transparent など）を指定してください`,
                            'error',
                            rawLine
                        ));
                    }
                }
            }
        }

        // 4.5 border / border-top / outline 等の複合ショートハンドおよび border-style / background の検証 (STEP 2 対策)
        if ((CSS_BORDER_SHORTHAND_PROPERTIES.has(lowProp) || lowProp === 'border-style' || lowProp === 'outline-style') && !cleanVal.startsWith('--')) {
            const strippedFuncs = cleanVal.replace(/[a-zA-Z_-]+\([^)]*\)/g, ' ');
            const tokens = strippedFuncs.split(/\s+/).filter(Boolean);
            for (const tok of tokens) {
                if (tok.startsWith('#') || /^[-+]?\d/.test(tok)) continue;
                const tokLow = tok.toLowerCase();
                if (CSS_GLOBAL_KEYWORDS.has(tokLow) || VALID_CSS_BORDER_STYLES.has(tokLow)) continue;
                if (CSS_BORDER_SHORTHAND_PROPERTIES.has(lowProp)) {
                    if (tokLow === 'thin' || tokLow === 'medium' || tokLow === 'thick') continue;
                    if (tokLow === 'transparent' || tokLow === 'currentcolor' || VALID_CSS_COLOR_NAMES.has(tokLow)) continue;
                }
                const closestStyle = findClosestInCollection(tokLow, VALID_CSS_BORDER_STYLES, 2);
                const closestColor = CSS_BORDER_SHORTHAND_PROPERTIES.has(lowProp) ? findClosestInCollection(tokLow, VALID_CSS_COLOR_NAMES, 2) : null;
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.lastIndexOf(tok) + 1),
                    `CSSプロパティ「${lowProp}」の値「${tok}」は正しくありません`,
                    closestStyle
                        ? `線の種類「${closestStyle}」のスペルミスではありませんか？（例: 2px ${closestStyle} #00ff66）`
                        : closestColor
                            ? `色名「${closestColor}」のスペルミスではありませんか？または「#00ff66」のようなカラーコードで指定してください`
                            : `「2px solid #00ff66」のように太さ・線の種類（solid, dashed 等）・色を指定してください`,
                    'error',
                    rawLine
                ));
            }
        } else if (lowProp === 'background' && !cleanVal.startsWith('--')) {
            const strippedFuncs = cleanVal.replace(/[a-zA-Z_-]+\([^)]*\)/g, ' ');
            const tokens = strippedFuncs.split(/[\s,/]+/).filter(Boolean);
            for (const tok of tokens) {
                if (tok.startsWith('#') || /^[-+]?\d/.test(tok)) continue;
                const tokLow = tok.toLowerCase();
                if (CSS_GLOBAL_KEYWORDS.has(tokLow) || VALID_CSS_BACKGROUND_KEYWORDS.has(tokLow) || VALID_CSS_COLOR_NAMES.has(tokLow)) continue;
                const closestColor = findClosestInCollection(tokLow, VALID_CSS_COLOR_NAMES, 2);
                const closestBgKw = findClosestInCollection(tokLow, VALID_CSS_BACKGROUND_KEYWORDS, 2);
                issues.push(createIssue(
                    lineNum,
                    Math.max(1, rawLine.lastIndexOf(tok) + 1),
                    `CSSプロパティ「background」の値「${tok}」は正しくありません`,
                    closestColor
                        ? `色名「${closestColor}」のスペルミスではありませんか？または「#080d1a」のようなカラーコードで指定してください`
                        : closestBgKw
                            ? `「${closestBgKw}」のスペルミスではありませんか？`
                            : `「#080d1a」のようなカラーコード、または正しい色名を指定してください`,
                    'error',
                    rawLine
                ));
            }
        }

        // 5. 数値・サイズ専用プロパティ (width, height, margin, padding, opacity, z-index 等) に不正な英単語が指定された場合
        if (CSS_NUMERIC_OR_LENGTH_PROPERTIES.has(lowProp) && !cleanVal.includes('(') && !cleanVal.startsWith('--')) {
            const tokens = cleanVal.split(/[\s/]+/).filter(Boolean);
            for (const tok of tokens) {
                const tokLow = tok.toLowerCase();
                if (/^[a-zA-Z-]+$/.test(tokLow)) {
                    if (!CSS_ALLOWED_LENGTH_KEYWORDS.has(tokLow) && !CSS_GLOBAL_KEYWORDS.has(tokLow)) {
                        const closestKw = findClosestInCollection(tokLow, CSS_ALLOWED_LENGTH_KEYWORDS, 2);
                        issues.push(createIssue(
                            lineNum,
                            Math.max(1, rawLine.lastIndexOf(tok) + 1),
                            `CSSプロパティ「${lowProp}」の値「${tok}」は正しくありません`,
                            closestKw
                                ? `「${closestKw}」のスペルミスではありませんか？または数値＋単位（例: 10px, 100%）を指定してください`
                                : `「${lowProp}」には数値＋単位（例: 16px, 100%）または auto などを指定してください`,
                            'error',
                            rawLine
                        ));
                    } else if (CSS_UNITLESS_NUMERIC_PROPERTIES.has(lowProp) && tokLow !== 'auto' && !CSS_GLOBAL_KEYWORDS.has(tokLow)) {
                        issues.push(createIssue(
                            lineNum,
                            Math.max(1, rawLine.lastIndexOf(tok) + 1),
                            `CSSプロパティ「${lowProp}」の値「${tok}」は正しくありません`,
                            `「${lowProp}」には数値を指定してください（例: ${lowProp === 'opacity' ? '0.8' : '1'}）`,
                            'error',
                            rawLine
                        ));
                    }
                }
            }
        }
    }

    /**
     * 6. CSS (style.css / <style>) チェック
     * （プロパティ名タイポ・値タイポ・単位ミス・セミコロン抜け・中括弧抜け・擬似クラスタイポ・未閉じコメント・孤立テキストまで完全対応）
     */
    function checkCSS(code, lineOffset) {
        const offset = lineOffset || 0;
        const issues = [];
        const lines = code.split('\n');
        let inBlockComment = false;
        let blockCommentStartLine = 1;
        let blockCommentStartCol = 1;
        let braceDepth = 0;

        // コメントを除去した行配列を作成（コメント内の記号による誤判定を防止）
        const cleanLines = [];
        for (let i = 0; i < lines.length; i++) {
            let line = lines[i];
            if (inBlockComment) {
                const closeIdx = line.indexOf('*/');
                if (closeIdx !== -1) {
                    inBlockComment = false;
                    line = ' '.repeat(closeIdx + 2) + line.substring(closeIdx + 2);
                } else {
                    cleanLines.push('');
                    continue;
                }
            }
            while (true) {
                const openIdx = line.indexOf('/*');
                if (openIdx === -1) break;
                const closeIdx = line.indexOf('*/', openIdx + 2);
                if (closeIdx !== -1) {
                    line = line.substring(0, openIdx) + ' '.repeat(closeIdx + 2 - openIdx) + line.substring(closeIdx + 2);
                } else {
                    inBlockComment = true;
                    blockCommentStartLine = i + 1;
                    blockCommentStartCol = openIdx + 1;
                    line = line.substring(0, openIdx);
                    break;
                }
            }
            cleanLines.push(line);
        }

        if (inBlockComment) {
            issues.push(createIssue(
                offset + blockCommentStartLine,
                blockCommentStartCol,
                `CSSのコメント「 /* 」が閉じられていません（対応する「 */ 」がありません）`,
                `コメントの終わりに「 */ 」を追加してください`,
                'error',
                lines[blockCommentStartLine - 1] || ''
            ));
        }

        // 単一宣言（prop: val）を検査する内部関数
        function checkSingleCssDeclaration(declText, lineIdx, rawLine, requireSemicolon) {
            const trimmed = declText.trim();
            if (!trimmed) return;
            if (!trimmed.includes(':')) {
                if (/^[a-zA-Z-]+\s+[^,{}]+$/.test(trimmed)) {
                    issues.push(createIssue(
                        offset + lineIdx + 1,
                        Math.max(1, rawLine.indexOf(trimmed) + 1),
                        `CSSのプロパティ名と値の間にコロン（:）がありません`,
                        `「 プロパティ名: 値; 」のようにコロン（:）で区切ってください`,
                        'error',
                        rawLine
                    ));
                } else if (/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
                    issues.push(createIssue(
                        offset + lineIdx + 1,
                        Math.max(1, rawLine.indexOf(trimmed) + 1),
                        `CSSブロック内に不完全な記述「${trimmed}」があります`,
                        `「 プロパティ名: 値; 」の形式で記述するか、不要な文字を削除してください`,
                        'error',
                        rawLine
                    ));
                }
                return;
            }
            if (trimmed.includes('::')) {
                issues.push(createIssue(
                    offset + lineIdx + 1,
                    Math.max(1, rawLine.indexOf('::') + 1),
                    `CSSのプロパティ宣言でコロンが2つ連続しています（::）`,
                    `プロパティ名と値の間はコロン1つ（:）にしてください`,
                    'error',
                    rawLine
                ));
            }
            if (trimmed.includes(';;')) {
                issues.push(createIssue(
                    offset + lineIdx + 1,
                    Math.max(1, rawLine.indexOf(';;') + 1),
                    `CSSのセミコロンが2つ連続しています（;;）`,
                    `行末のセミコロンは1つ（;）にしてください`,
                    'error',
                    rawLine
                ));
            }
            const colonIdx = trimmed.indexOf(':');
            const propName = trimmed.substring(0, colonIdx).trim();
            const valPart = trimmed.substring(colonIdx + 1).replace(/^:+/, '').replace(/;/g, '').trim();

            if (propName && !propName.startsWith('--') && !propName.startsWith('-')) {
                const lowProp = propName.toLowerCase();
                if (!KNOWN_CSS_PROPERTIES.has(lowProp)) {
                    const closest = findClosestCssProperty(lowProp);
                    const hint = closest
                        ? `「${closest}」のスペルミスではありませんか？（例: ${closest}: ...;）`
                        : `正しいCSSプロパティ名かスペルを確認してください`;
                    issues.push(createIssue(
                        offset + lineIdx + 1,
                        Math.max(1, rawLine.indexOf(propName) + 1),
                        `「${propName}」は未知のCSSプロパティ名です`,
                        hint,
                        'error',
                        rawLine
                    ));
                }
            }

            if (!valPart) {
                issues.push(createIssue(
                    offset + lineIdx + 1,
                    Math.max(1, rawLine.indexOf(':') + 1),
                    `CSSのプロパティ値が入力されていません`,
                    `コロン（:）の後に色やサイズなどの値を入力してください（例: color: #ffffff;）`,
                    'error',
                    rawLine
                ));
            } else {
                const valWithoutUrlAndQuotes = valPart.replace(/url\([^)]*\)/gi, '').replace(/"[^"]*"|'[^']*'/g, '');
                if (valWithoutUrlAndQuotes.includes(':')) {
                    issues.push(createIssue(
                        offset + lineIdx + 1,
                        Math.max(1, rawLine.lastIndexOf(':') + 1),
                        `1行に複数のCSSプロパティがセミコロン（;）なしで並んでいます`,
                        `各プロパティの後ろを「 ; 」で区切るか、改行して1行ずつ記述してください`,
                        'error',
                        rawLine
                    ));
                } else {
                    validateCssPropertyValue(propName, valPart, offset + lineIdx + 1, rawLine, issues);
                }
            }

            if (requireSemicolon && !trimmed.endsWith(';')) {
                issues.push(createIssue(
                    offset + lineIdx + 1,
                    rawLine.length,
                    `CSSプロパティ末尾のセミコロン（;）が抜けています`,
                    `行末に「 ; 」を追加してください（例: ${propName}: ${valPart || '...'};）`,
                    'error',
                    rawLine
                ));
            }
        }

        // セレクタ部分の構文・@ルール・擬似クラスタイポ検査
        function checkCssSelector(selectorText, lineIdx, rawLine) {
            const sel = selectorText.trim();
            if (!sel || sel === 'from' || sel === 'to' || /^[\d.%\s,]+$/.test(sel)) return;

            if (sel.startsWith('@')) {
                const atMatch = sel.match(/^@([a-zA-Z-]+)/);
                if (atMatch) {
                    const atName = atMatch[1].toLowerCase();
                    if (!VALID_CSS_AT_RULES.has(atName)) {
                        const closestAt = findClosestInCollection(atName, VALID_CSS_AT_RULES, 2);
                        issues.push(createIssue(
                            offset + lineIdx + 1,
                            Math.max(1, rawLine.indexOf('@') + 1),
                            `CSSの「@${atMatch[1]}」は存在しない @ルールです`,
                            closestAt
                                ? `「@${closestAt}」のスペルミスではありませんか？`
                                : `@media や @keyframes など正しい @ルール名を指定してください`,
                            'error',
                            rawLine
                        ));
                    }
                }
                return;
            }

            if (sel.includes('..')) {
                issues.push(createIssue(
                    offset + lineIdx + 1,
                    Math.max(1, rawLine.indexOf('..') + 1),
                    `CSSセレクタにピリオドが2つ連続しています（..）`,
                    `クラス指定のピリオドは1つにしてください（例: .class-name）`,
                    'error',
                    rawLine
                ));
            }

            if (sel.endsWith(',')) {
                issues.push(createIssue(
                    offset + lineIdx + 1,
                    Math.max(1, rawLine.lastIndexOf(',') + 1),
                    `CSSセレクタの末尾に余分なカンマ（,）があります`,
                    `「 { 」の直前のカンマを削除するか、続くセレクタを入力してください`,
                    'error',
                    rawLine
                ));
            }

            // 擬似クラス・擬似要素のタイポ検知 (:hovr, :befor 等)
            const pseudoRegex = /::?([a-zA-Z-]+)(?:\([^)]*\))?/g;
            let pMatch;
            while ((pMatch = pseudoRegex.exec(sel)) !== null) {
                const pseudoName = pMatch[1].toLowerCase();
                if (pseudoName.startsWith('-webkit-') || pseudoName.startsWith('-moz-')) continue;
                if (!VALID_CSS_PSEUDOS.has(pseudoName)) {
                    const closestPseudo = findClosestInCollection(pseudoName, VALID_CSS_PSEUDOS, 2);
                    issues.push(createIssue(
                        offset + lineIdx + 1,
                        Math.max(1, rawLine.indexOf(pMatch[0]) + 1),
                        `CSSの擬似クラス「${pMatch[0]}」は正しくありません`,
                        closestPseudo
                            ? `「:${closestPseudo}」のスペルミスではありませんか？`
                            : `正しい擬似クラス名（:hover, :active, :focus など）を確認してください`,
                        'error',
                        rawLine
                    ));
                }
            }
            // セレクタ内のタグ名・識別子（#id, .class, [attr], :pseudo, *, >, +, ~ を除いた英単語）が有効なHTMLタグ名か検証
            const withoutAttrAndPseudo = sel
                .replace(/\[[^\]]*\]/g, ' ')
                .replace(/::?[a-zA-Z-]+(?:\([^)]*\))?/g, ' ')
                .replace(/[#.][a-zA-Z_-][a-zA-Z0-9_-]*/g, ' ');
            const tagTokens = withoutAttrAndPseudo.split(/[\s>+~,]+/).filter(Boolean);
            for (const tok of tagTokens) {
                if (tok === '*' || /^[\d.%]+$/.test(tok)) continue;
                const lowTok = tok.toLowerCase();
                if (!KNOWN_HTML_TAGS.has(lowTok) && !KNOWN_HTML_TAGS.has(tok)) {
                    const closestTag = findClosestInCollection(lowTok, KNOWN_HTML_TAGS, 2, COMMON_HTML_TAGS);
                    issues.push(createIssue(
                        offset + lineIdx + 1,
                        Math.max(1, rawLine.indexOf(tok) + 1),
                        `CSSセレクタに不明な要素名または不要な文字「${tok}」があります`,
                        closestTag
                            ? `HTMLタグ「${closestTag}」のスペルミスか、クラス「.${tok}」・ID「#${tok}」の記号抜けではありませんか？`
                            : `クラスなら先頭に「.」、IDなら先頭に「#」を付けるか、不要な文字であれば削除してください`,
                        'error',
                        rawLine
                    ));
                }
            }
        }

        // 構文解析
        let pendingProperty = null; // 複数行にわたるプロパティ宣言の追跡
        let insideAtMedia = false;
        let atMediaDepth = 0;
        let insideAtKeyframes = false;
        let atKeyframesDepth = 0;
        let suppressConsecutiveOutsideProps = false;

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            const clean = cleanLines[i].trim();

            if (!clean) continue;

            const hasOpenBrace = clean.includes('{');
            const hasCloseBrace = clean.includes('}');
            if (hasOpenBrace || hasCloseBrace) {
                suppressConsecutiveOutsideProps = false;
            }
            const depthBeforeLine = braceDepth;

            if (hasOpenBrace && /^@media\b/i.test(clean)) {
                insideAtMedia = true;
                atMediaDepth = depthBeforeLine + 1;
            }
            if (hasOpenBrace && /^@(?:-webkit-)?keyframes\b/i.test(clean)) {
                insideAtKeyframes = true;
                atKeyframesDepth = depthBeforeLine + 1;
            }

            // 1行完結ルール（例: 0%, 49% { opacity: 1; } や .box { positio: relative; }）の検査
            if (hasOpenBrace && hasCloseBrace) {
                const openIdx = clean.indexOf('{');
                const closeIdx = clean.lastIndexOf('}');
                if (openIdx < closeIdx) {
                    const selPart = clean.substring(0, openIdx).trim();
                    const innerPart = clean.substring(openIdx + 1, closeIdx).trim();
                    if (selPart) checkCssSelector(selPart, i, rawLine);
                    if (innerPart && !innerPart.includes('{')) {
                        if (innerPart.includes(';;')) {
                            issues.push(createIssue(
                                offset + i + 1,
                                Math.max(1, rawLine.indexOf(';;') + 1),
                                `CSSのセミコロンが2つ連続しています（;;）`,
                                `セミコロンは1つ（;）にしてください`,
                                'error',
                                rawLine
                            ));
                        }
                        const decls = innerPart.split(';');
                        for (let d = 0; d < decls.length; d++) {
                            const decl = decls[d].trim();
                            if (!decl) continue;
                            checkSingleCssDeclaration(decl + ';', i, rawLine, false);
                        }
                    }
                }
            } else if (hasOpenBrace) {
                const openIdx = clean.indexOf('{');
                const selPart = clean.substring(0, openIdx).trim();
                if (selPart) checkCssSelector(selPart, i, rawLine);
            }

            // ブロック深度を更新
            for (let c = 0; c < clean.length; c++) {
                if (clean[c] === '{') braceDepth++;
                else if (clean[c] === '}') {
                    braceDepth = Math.max(0, braceDepth - 1);
                    if (insideAtMedia && braceDepth < atMediaDepth) {
                        insideAtMedia = false;
                    }
                    if (insideAtKeyframes && braceDepth < atKeyframesDepth) {
                        insideAtKeyframes = false;
                    }
                    if (pendingProperty) {
                        issues.push(createIssue(
                            offset + pendingProperty.line,
                            pendingProperty.col,
                            `CSSのプロパティ値が入力されていません`,
                            `コロン（:）の後に色やサイズなどの値を入力してください（例: color: #ffffff;）`,
                            'error',
                            lines[pendingProperty.line - 1]
                        ));
                        pendingProperty = null;
                    }
                }
            }

            // 中括弧「{」の外（depth === 0）に書かれた行の検査
            if (!hasOpenBrace && !hasCloseBrace && depthBeforeLine === 0) {
                if (clean.startsWith('@')) {
                    checkCssSelector(clean, i, rawLine);
                    continue;
                }
                if (clean.includes(':')) {
                    const colonIdx = clean.indexOf(':');
                    const propCandidate = clean.substring(0, colonIdx).trim();
                    const afterColon = clean.substring(colonIdx);
                    const isPseudoSelector = /^:(?:not|is|where|has|hover|focus|active|visited|disabled|checked|first-child|last-child|nth-child|root|empty|before|after)\b/i.test(afterColon);
                    if (!isPseudoSelector && !clean.endsWith(',') && /^[a-zA-Z-]+$/.test(propCandidate)) {
                        if (!suppressConsecutiveOutsideProps) {
                            issues.push(createIssue(
                                offset + i + 1,
                                Math.max(1, rawLine.indexOf(propCandidate) + 1),
                                `CSSプロパティ「${propCandidate}」が波括弧「 { ... } 」の外に書かれています`,
                                `直前のセレクタの後ろに開き波括弧「 { 」が抜けていないか確認してください`,
                                'error',
                                rawLine
                            ));
                            suppressConsecutiveOutsideProps = true;
                        }
                        checkSingleCssDeclaration(clean, i, rawLine, true);
                        continue;
                    }
                }
                // 複数行セレクタ（直後の非空行が { で始まる、またはカンマ区切りで次行へ続くセレクタ）かどうかを確認
                let leadsToOpenBrace = false;
                for (let j = i + 1; j < lines.length; j++) {
                    const nextClean = cleanLines[j].trim();
                    if (!nextClean) continue;
                    if (nextClean.startsWith('{') || (clean.endsWith(',') && nextClean.includes('{'))) {
                        leadsToOpenBrace = true;
                        break;
                    }
                    if (clean.endsWith(',') && (nextClean.endsWith(',') || nextClean.includes('{'))) {
                        continue;
                    }
                    break;
                }
                if (leadsToOpenBrace) {
                    checkCssSelector(clean.replace(/,\s*$/, ''), i, rawLine);
                } else {
                    issues.push(createIssue(
                        offset + i + 1,
                        Math.max(1, rawLine.indexOf(clean) + 1),
                        `CSSのセレクタまたは記述「${clean}」の後に波括弧「 { ... } 」がありません`,
                        `セレクタの後ろに「 { プロパティ: 値; } 」を書くか、不要なテキストであれば削除してください`,
                        'error',
                        rawLine
                    ));
                }
                continue;
            }

            if (!hasOpenBrace && !hasCloseBrace && braceDepth > 0) {
                if (pendingProperty) {
                    // もし現在の行が新しいプロパティ宣言（例: margin: 0;）である場合、
                    // 直前の pendingProperty は値が入力されないまま新しい行が始まったと判定してエラーを発行
                    const isNewPropertyDeclaration = clean.includes(':') && !clean.startsWith('@') && /^[a-zA-Z_-][a-zA-Z0-9_-]*\s*:/.test(clean);
                    if (isNewPropertyDeclaration) {
                        issues.push(createIssue(
                            offset + pendingProperty.line,
                            pendingProperty.col,
                            `CSSのプロパティ値が入力されていません`,
                            `コロン（:）の後に色やサイズなどの値を入力してください（例: ${pendingProperty.propName}: ...;）`,
                            'error',
                            lines[pendingProperty.line - 1]
                        ));
                        pendingProperty = null;
                    }
                }

                if (pendingProperty) {
                    // 複数行プロパティの継続行
                    pendingProperty.valAccum += ' ' + clean;
                    if (clean.includes(';')) {
                        const finalVal = pendingProperty.valAccum.replace(/;/g, '').trim();
                        if (!finalVal) {
                            issues.push(createIssue(
                                offset + pendingProperty.line,
                                pendingProperty.col,
                                `CSSのプロパティ値が入力されていません`,
                                `コロン（:）の後に色やサイズなどの値を入力してください（例: color: #ffffff;）`,
                                'error',
                                lines[pendingProperty.line - 1]
                            ));
                        } else {
                            validateCssPropertyValue(pendingProperty.propName, finalVal, offset + pendingProperty.line, lines[pendingProperty.line - 1], issues);
                        }
                        pendingProperty = null;
                    } else if (clean.endsWith(',')) {
                        // 次の行へ継続
                    } else {
                        let nextHasValue = false;
                        for (let j = i + 1; j < lines.length; j++) {
                            const nextClean = cleanLines[j].trim();
                            if (!nextClean) continue;
                            if (nextClean.includes('{') || nextClean.includes('}')) break;
                            if (nextClean.includes(':')) break;
                            nextHasValue = true;
                            break;
                        }
                        if (!nextHasValue) {
                            issues.push(createIssue(
                                offset + i + 1,
                                rawLine.length,
                                `CSSプロパティ末尾のセミコロン（;）が抜けています`,
                                `行末に「 ; 」を追加してください（例: color: red;）`,
                                'error',
                                rawLine
                            ));
                            pendingProperty = null;
                        }
                    }
                } else if (clean.includes(':')) {
                    if (clean.includes('::') && !(insideAtMedia && braceDepth === atMediaDepth)) {
                        issues.push(createIssue(
                            offset + i + 1,
                            Math.max(1, rawLine.indexOf('::') + 1),
                            `CSSのプロパティ宣言でコロンが2つ連続しています（::）`,
                            `プロパティ名と値の間はコロン1つ（:）にしてください`,
                            'error',
                            rawLine
                        ));
                    }
                    if (clean.includes(';;')) {
                        issues.push(createIssue(
                            offset + i + 1,
                            Math.max(1, rawLine.indexOf(';;') + 1),
                            `CSSのセミコロンが2つ連続しています（;;）`,
                            `行末のセミコロンは1つ（;）にしてください`,
                            'error',
                            rawLine
                        ));
                    }

                    const colonIdx = clean.indexOf(':');
                    const propName = clean.substring(0, colonIdx).trim();
                    const valPart = clean.substring(colonIdx + 1).replace(/^:+/, '').replace(/;/g, '').trim();

                    // セレクタが閉じ括弧なしで次のセレクタに入った場合の検知 (例: .btn:hover { が来る前に前ブロックの } が抜けた)
                    if (propName.includes(' ') || propName.startsWith('.') || propName.startsWith('#')) {
                        if (insideAtMedia && braceDepth === atMediaDepth) {
                            // @media 直下の複数行セレクタ行
                            checkCssSelector(clean, i, rawLine);
                            continue;
                        }
                        issues.push(createIssue(
                            offset + i + 1,
                            Math.max(1, rawLine.indexOf(propName) + 1),
                            `直前のCSSブロックの閉じ波括弧「 } 」が抜けています`,
                            `新しいセレクタを書く前に「 } 」で前のブロックを閉じてください`,
                            'error',
                            rawLine
                        ));
                        continue;
                    }

                    // 1行にセミコロンなしで複数プロパティが書かれた場合の検知 (例: width: 100px height: 50px;)
                    const valWithoutUrlAndQuotes = valPart.replace(/url\([^)]*\)/gi, '').replace(/"[^"]*"|'[^']*'/g, '');
                    if (!clean.slice(colonIdx + 1).includes(';') && valWithoutUrlAndQuotes.includes(':')) {
                        issues.push(createIssue(
                            offset + i + 1,
                            Math.max(1, rawLine.lastIndexOf(':') + 1),
                            `1行に複数のCSSプロパティがセミコロン（;）なしで並んでいます`,
                            `各プロパティの後ろを「 ; 」で区切るか、改行して1行ずつ記述してください`,
                            'error',
                            rawLine
                        ));
                        continue;
                    }
                    // 行末に ; はあるが途中に別の : がある場合 (例: width: 100px height: 50px;)
                    const semiParts = clean.split(';').map(s => s.trim()).filter(Boolean);
                    if (semiParts.length > 1) {
                        for (const sp of semiParts) {
                            checkSingleCssDeclaration(sp + ';', i, rawLine, false);
                        }
                        continue;
                    } else if (valWithoutUrlAndQuotes.includes(':')) {
                        issues.push(createIssue(
                            offset + i + 1,
                            Math.max(1, rawLine.lastIndexOf(':') + 1),
                            `1行に複数のCSSプロパティがセミコロン（;）なしで並んでいます`,
                            `前のプロパティの後ろに「 ; 」を追加してください`,
                            'error',
                            rawLine
                        ));
                        continue;
                    }

                    // プロパティ名のタイポ・未知プロパティ検証
                    if (propName && !propName.startsWith('--') && !propName.startsWith('-')) {
                        const lowProp = propName.toLowerCase();
                        if (!KNOWN_CSS_PROPERTIES.has(lowProp)) {
                            const closest = findClosestCssProperty(lowProp);
                            const hint = closest
                                ? `「${closest}」のスペルミスではありませんか？（例: ${closest}: ...;）`
                                : `正しいCSSプロパティ名かスペルを確認してください`;
                            issues.push(createIssue(
                                offset + i + 1,
                                rawLine.indexOf(propName) + 1,
                                `「${propName}」は未知のCSSプロパティ名です`,
                                hint,
                                'error',
                                rawLine
                            ));
                        }
                    }

                    if (!clean.includes(';')) {
                        if (!valPart || clean.endsWith(',')) {
                            pendingProperty = {
                                line: i + 1,
                                col: rawLine.indexOf(':') + 1,
                                propName: propName,
                                valAccum: valPart
                            };
                        } else {
                            let nextHasValue = false;
                            for (let j = i + 1; j < lines.length; j++) {
                                const nextClean = cleanLines[j].trim();
                                if (!nextClean) continue;
                                if (nextClean.includes('{') || nextClean.includes('}')) break;
                                if (nextClean.includes(':')) break;
                                nextHasValue = true;
                                break;
                            }
                            if (nextHasValue) {
                                pendingProperty = {
                                    line: i + 1,
                                    col: rawLine.indexOf(':') + 1,
                                    propName: propName,
                                    valAccum: valPart
                                };
                            } else {
                                validateCssPropertyValue(propName, valPart, offset + i + 1, rawLine, issues);
                                issues.push(createIssue(
                                    offset + i + 1,
                                    rawLine.length,
                                    `CSSプロパティ末尾のセミコロン（;）が抜けています`,
                                    `行末に「 ; 」を追加してください（例: color: red;）`,
                                    'error',
                                    rawLine
                                ));
                            }
                        }
                    } else {
                        if (!valPart) {
                            issues.push(createIssue(
                                offset + i + 1,
                                rawLine.indexOf(':') + 1,
                                `CSSのプロパティ値が入力されていません`,
                                `コロン（:）の後に色やサイズなどの値を入力してください（例: color: #ffffff;）`,
                                'error',
                                rawLine
                            ));
                        } else {
                            validateCssPropertyValue(propName, valPart, offset + i + 1, rawLine, issues);
                        }
                    }
                } else if (/^[a-zA-Z-]+\s+[^,{]+$/.test(clean)) {
                    if (insideAtMedia && braceDepth === atMediaDepth) {
                        // @media 内の複数行セレクタか確認
                        let leadsToOpenBrace = false;
                        for (let j = i + 1; j < lines.length; j++) {
                            const nextClean = cleanLines[j].trim();
                            if (!nextClean) continue;
                            if (nextClean.includes('{')) { leadsToOpenBrace = true; break; }
                            if (nextClean.includes('}') || nextClean.includes(';')) break;
                        }
                        if (leadsToOpenBrace) continue;
                    }
                    if (insideAtKeyframes && braceDepth === atKeyframesDepth) {
                        // @keyframes 内のキーフレームセレクタ (from, to, 0% 等)
                        let leadsToOpenBrace = false;
                        for (let j = i + 1; j < lines.length; j++) {
                            const nextClean = cleanLines[j].trim();
                            if (!nextClean) continue;
                            if (nextClean.includes('{')) { leadsToOpenBrace = true; break; }
                            if (nextClean.includes('}') || nextClean.includes(';')) break;
                        }
                        if (leadsToOpenBrace) continue;
                    }
                    issues.push(createIssue(
                        offset + i + 1,
                        rawLine.indexOf(clean) + 1,
                        `CSSのプロパティ名と値の間にコロン（:）がありません`,
                        `「 プロパティ名: 値; 」のようにコロン（:）で区切ってください`,
                        'error',
                        rawLine
                    ));
                } else if (insideAtKeyframes && braceDepth === atKeyframesDepth) {
                    // @keyframes 内のキーフレームセレクタ (0%, 50%, 100% など)
                    let leadsToOpenBrace = false;
                    for (let j = i + 1; j < lines.length; j++) {
                        const nextClean = cleanLines[j].trim();
                        if (!nextClean) continue;
                        if (nextClean.includes('{')) { leadsToOpenBrace = true; break; }
                        if (nextClean.includes('}') || nextClean.includes(';')) break;
                    }
                    if (!leadsToOpenBrace && !clean.endsWith(',')) {
                        issues.push(createIssue(
                            offset + i + 1,
                            Math.max(1, rawLine.indexOf(clean) + 1),
                            `キーフレームセレクタ「${clean}」の後に波括弧「 { 」がありません`,
                            `キーフレームの後ろに「 { ... } 」を記述してください`,
                            'error',
                            rawLine
                        ));
                    }
                } else if (!(insideAtMedia && braceDepth === atMediaDepth && clean.endsWith(','))) {
                    issues.push(createIssue(
                        offset + i + 1,
                        Math.max(1, rawLine.indexOf(clean) + 1),
                        `CSSブロック内に不正な記述「${clean}」があります`,
                        `「 プロパティ名: 値; 」の形式で記述するか、不要な文字を削除してください`,
                        'error',
                        rawLine
                    ));
                }
            }
        }

        return issues;
    }

    const VALID_HTML_BOOLEAN_ATTRIBUTES = new Set([
        'allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls',
        'crossorigin', 'default', 'defer', 'disabled', 'formnovalidate', 'hidden', 'inert',
        'ismap', 'itemscope', 'loop', 'multiple', 'muted', 'nomodule',
        'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed',
        'selected', 'shadowrootclonable', 'shadowrootdelegatesfocus', 'shadowrootserializable'
    ]);

    const SVG_SELF_CLOSING_TAGS = new Set([
        'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse',
        'use', 'stop', 'g', 'defs', 'clippath', 'lineargradient', 'radialgradient', 'mask', 'pattern', 'image'
    ]);

    /**
     * HTMLの行配列から開始タグ・閉じタグの出現マップを抽出するヘルパー（エラー発生前後のタグ比較用）
     */
    function extractHtmlTagTokensFromLines(linesArr) {
        const openTags = [];
        const closeTags = [];
        if (!Array.isArray(linesArr) || linesArr.length === 0) return { openTags, closeTags };
        const joined = linesArr.join('\n').replace(/<!--[\s\S]*?-->/g, ' ');
        const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[\s\S]*?>/g;
        let m;
        while ((m = tagRe.exec(joined)) !== null) {
            const isClose = m[1] === '/';
            const tLow = m[2].toLowerCase();
            if (isClose) closeTags.push(tLow);
            else openTags.push(tLow);
        }
        return { openTags, closeTags };
    }

    /**
     * 7. HTML (index.html) チェック
     * （エラー発生前後の差分・ペア文脈による原因特定、タグタイポ時のスタック自動回復、連鎖エラー抑止）
     */
    function checkHTML(code, changedLines, diffInfo) {
        const issues = [];
        const lines = code.split('\n');

        let inComment = false;
        let commentStartLine = 1;
        let commentStartCol = 1;
        let inScript = false;
        let inStyle = false;
        let scriptLines = [];
        let scriptStartLine = 0;
        let styleLines = [];
        let styleStartLine = 0;
        const tagStack = [];
        const seenHtmlIds = new Map(); // id -> lineNum

        const isLineTouched = (ln) => Boolean(
            (diffInfo && diffInfo.activeAnchors && diffInfo.activeAnchors.has(ln)) ||
            (changedLines && changedLines.has(ln))
        );

        const htmlHunks = (diffInfo && Array.isArray(diffInfo.hunks))
            ? diffInfo.hunks.map(h => {
                const oldT = extractHtmlTagTokensFromLines(h.oldLinesSlice);
                const newT = extractHtmlTagTokensFromLines(h.newLinesSlice);
                const removedOpen = [...oldT.openTags];
                for (const nt of newT.openTags) {
                    const idx = removedOpen.indexOf(nt);
                    if (idx !== -1) removedOpen.splice(idx, 1);
                }
                const removedClose = [...oldT.closeTags];
                for (const nt of newT.closeTags) {
                    const idx = removedClose.indexOf(nt);
                    if (idx !== -1) removedClose.splice(idx, 1);
                }
                return {
                    anchorLine: Math.min(lines.length, Math.max(1, h.anchorNewLine || 1)),
                    newStart: h.newStart,
                    newEnd: h.newEnd,
                    removedOpen: removedOpen.filter(t => KNOWN_HTML_TAGS.has(t)),
                    removedClose: removedClose.filter(t => KNOWN_HTML_TAGS.has(t))
                };
            })
            : [];

        const commentMaskedFull = code.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
        const commentMaskedLines = commentMaskedFull.split('\n');

        function hasExactClosingTagAhead(fromLineIdx, targetTagLow) {
            const re = new RegExp(`<\\/${targetTagLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*>`, 'i');
            for (let k = fromLineIdx; k < commentMaskedLines.length; k++) {
                if (re.test(commentMaskedLines[k])) return true;
            }
            return false;
        }

        function inferUnmatchedClosingTagAhead(fromLineIdx, typoTagLow) {
            const localOpenCounts = new Map();
            for (const st of tagStack) {
                localOpenCounts.set(st.tag, (localOpenCounts.get(st.tag) || 0) + 1);
            }
            const tailText = commentMaskedLines.slice(fromLineIdx + 1).join('\n');
            if (!tailText) return null;
            const unmatchedCloseCandidates = new Set();
            const tagScanRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[\s\S]*?>/g;
            let tm;
            while ((tm = tagScanRe.exec(tailText)) !== null) {
                const fullTag = tm[0];
                const isCl = tm[1] === '/';
                const isSelfCl = !isCl && /\/\s*>$/.test(fullTag);
                const tName = tm[2].toLowerCase();
                if (VOID_HTML_TAGS.has(tName) || isSelfCl) continue;
                if (!isCl) {
                    localOpenCounts.set(tName, (localOpenCounts.get(tName) || 0) + 1);
                } else {
                    const cur = localOpenCounts.get(tName) || 0;
                    if (cur > 0) {
                        localOpenCounts.set(tName, cur - 1);
                    } else if (KNOWN_HTML_TAGS.has(tName)) {
                        unmatchedCloseCandidates.add(tName);
                    }
                }
            }
            if (unmatchedCloseCandidates.size === 0) return null;
            return findClosestInCollection(typoTagLow, unmatchedCloseCandidates, 2, COMMON_HTML_TAGS);
        }

        function checkOutsideTagSegment(segText, lineIdx, segStartCol, rawLine) {
            if (!segText) return;
            const strayGtIdx = segText.indexOf('>');
            if (strayGtIdx !== -1) {
                issues.push(createIssue(
                    lineIdx + 1,
                    segStartCol + strayGtIdx,
                    `HTMLタグの外に余分な閉じ山括弧「 > 」があります`,
                    `「 > 」が2つ連続していないか、または開始の「 < 」が消えていないか確認してください`,
                    'error',
                    rawLine,
                    isLineTouched(lineIdx + 1)
                ));
            }
            const trimmedSeg = segText.replace(/>/g, '').trim();
            if (trimmedSeg) {
                const topTag = tagStack.length > 0 ? tagStack[tagStack.length - 1].tag : null;
                const looksLikeBrokenTag = /\b(?:id|class|src|href|style|type|rel|width|height|data-[a-z-]+)\s*=/i.test(trimmedSeg) ||
                    /^(?:div|span|canvas|script|link|meta|title|head|body|html|button|img|a|p|h[1-6])\b/i.test(trimmedSeg);
                const isOutsideContentContainer = tagStack.length === 0 || topTag === 'html' || topTag === 'head';
                const isStrictElementOnlyParent = topTag === 'select' || topTag === 'svg' || topTag === 'tr' || topTag === 'ul' || topTag === 'ol';
                if ((isOutsideContentContainer && topTag !== 'title') || looksLikeBrokenTag || isStrictElementOnlyParent) {
                    issues.push(createIssue(
                        lineIdx + 1,
                        Math.max(1, rawLine.indexOf(trimmedSeg) + 1),
                        looksLikeBrokenTag
                            ? `HTMLタグの先頭の「 < 」が抜けているか、タグの外に属性「${trimmedSeg.slice(0, 25)}」が書かれています`
                            : `HTMLタグの外に不要な文字「${trimmedSeg.slice(0, 25)}」が書かれています`,
                        `タグの先頭に「 < 」があるか確認するか、不要な文字を削除してください`,
                        'error',
                        rawLine,
                        isLineTouched(lineIdx + 1)
                    ));
                }
            }
        }

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            let line = rawLine;

            // コメント処理 (<!-- ... -->)
            if (inComment) {
                const closeIdx = line.indexOf('-->');
                if (closeIdx !== -1) {
                    inComment = false;
                    line = ' '.repeat(closeIdx + 3) + line.substring(closeIdx + 3);
                } else {
                    continue;
                }
            }
            while (true) {
                const openIdx = line.indexOf('<!--');
                if (openIdx === -1) break;
                const closeIdx = line.indexOf('-->', openIdx + 4);
                if (closeIdx !== -1) {
                    line = line.substring(0, openIdx) + ' '.repeat(closeIdx + 3 - openIdx) + line.substring(closeIdx + 3);
                } else {
                    inComment = true;
                    commentStartLine = i + 1;
                    commentStartCol = openIdx + 1;
                    line = line.substring(0, openIdx);
                    break;
                }
            }

            // <script> 内の収集と終了チェック
            if (inScript) {
                const closeMatch = line.match(/<\/script\s*>/i);
                if (closeMatch) {
                    inScript = false;
                    const beforeClose = line.substring(0, closeMatch.index);
                    if (beforeClose.trim()) {
                        scriptLines.push(beforeClose);
                    }
                    if (scriptLines.length > 0) {
                        const scriptCode = scriptLines.join('\n');
                        // Cloudflare や Live Server 等の開発インフラ自動注入スクリプトは構文チェック対象外
                        const isPlatformInjected = /\/cdn-cgi\/|__CF\$cv\$params|cloudflare|\brefreshCSS\b|live-server|Live-Reloading|IsThisFirstTime_Log_From_LiveServer/i.test(scriptCode);
                        if (!isPlatformInjected) {
                            let jsIssues = []
                                .concat(checkFullwidthCharacters('inline.js', scriptCode))
                                .concat(checkUnclosedQuotes('inline.js', scriptCode))
                                .concat(checkBracketPairs('inline.js', scriptCode))
                                .concat(checkJavaScriptNativeSyntax(scriptCode, null, false));
                            if (jsIssues.length === 0) {
                                jsIssues = jsIssues.concat(checkJavaScriptSemanticAndConfigRefs('inline.js', scriptCode));
                            }
                            jsIssues.forEach(item => {
                                issues.push(createIssue(
                                    scriptStartLine + item.line,
                                    item.col,
                                    `<script>内のエラー: ${item.message}`,
                                    item.hint,
                                    'error',
                                    lines[scriptStartLine + item.line - 1] || ''
                                ));
                            });
                        }
                        scriptLines = [];
                    }
                    if (tagStack.length > 0 && tagStack[tagStack.length - 1].tag === 'script') {
                        tagStack.pop();
                    }
                    line = ' '.repeat(closeMatch.index + closeMatch[0].length) + line.substring(closeMatch.index + closeMatch[0].length);
                } else {
                    scriptLines.push(rawLine);
                    continue;
                }
            }

            // <style> 内の収集とCSSチェック
            if (inStyle) {
                const closeMatch = line.match(/<\/style\s*>/i);
                if (closeMatch) {
                    inStyle = false;
                    const beforeClose = line.substring(0, closeMatch.index);
                    if (beforeClose.trim()) {
                        styleLines.push(beforeClose);
                    }
                    if (styleLines.length > 0) {
                        const styleCode = styleLines.join('\n');
                        const cssIssues = []
                            .concat(checkFullwidthCharacters('inline.css', styleCode))
                            .concat(checkUnclosedQuotes('inline.css', styleCode))
                            .concat(checkBracketPairs('inline.css', styleCode))
                            .concat(checkCSS(styleCode, 0));
                        cssIssues.forEach(item => {
                            issues.push(createIssue(
                                styleStartLine + item.line,
                                item.col,
                                `<style>内のCSSエラー: ${item.message}`,
                                item.hint,
                                item.severity || 'error',
                                lines[styleStartLine + item.line - 1] || ''
                            ));
                        });
                        styleLines = [];
                    }
                    if (tagStack.length > 0 && tagStack[tagStack.length - 1].tag === 'style') {
                        tagStack.pop();
                    }
                    line = ' '.repeat(closeMatch.index + closeMatch[0].length) + line.substring(closeMatch.index + closeMatch[0].length);
                } else {
                    styleLines.push(rawLine);
                    continue;
                }
            }

            // 行内のタグと属性クォートを走査
            let pos = 0;
            while (pos < line.length) {
                const ltIdx = line.indexOf('<', pos);
                if (ltIdx === -1) {
                    checkOutsideTagSegment(line.substring(pos), i, pos + 1, rawLine);
                    break;
                }

                if (ltIdx > pos) {
                    checkOutsideTagSegment(line.substring(pos, ltIdx), i, pos + 1, rawLine);
                }

                // '<' から '>' までを探す（クォート内を考慮）
                let gtIdx = -1;
                let quoteChar = null;
                let quoteStartCol = 0;
                let unquotedQuoteIssue = false;
                for (let k = ltIdx + 1; k < line.length; k++) {
                    const ch = line[k];
                    if (quoteChar) {
                        if (ch === quoteChar) quoteChar = null;
                    } else {
                        if (ch === '"' || ch === "'") {
                            // 直前が「=」または空白でないのにクォートが現れた場合（例: id=gameCanvas" のような開きクォート抜け）
                            const prevChar = line[k - 1];
                            if (prevChar && prevChar !== '=' && !/\s/.test(prevChar)) {
                                issues.push(createIssue(
                                    i + 1,
                                    k + 1,
                                    `HTML属性の値を囲む開始の「 ${ch} 」が抜けています`,
                                    `「=」の直後に「 ${ch} 」を付けて属性値を囲んでください（例: id="gameCanvas"）`,
                                    'error',
                                    rawLine
                                ));
                                unquotedQuoteIssue = true;
                                break;
                            }
                            quoteChar = ch;
                            quoteStartCol = k + 1;
                        } else if (ch === '>') {
                            gtIdx = k;
                            break;
                        } else if (ch === '<') {
                            break;
                        }
                    }
                }

                if (unquotedQuoteIssue) {
                    break;
                }

                if (quoteChar) {
                    issues.push(createIssue(
                        i + 1,
                        quoteStartCol,
                        `HTMLタグ内の属性を囲む「 ${quoteChar} 」が閉じていません`,
                        `属性値の最後に「 ${quoteChar} 」と「 > 」があるか確認してください`,
                        'error',
                        rawLine
                    ));
                    break;
                }

                let tagContent = '';
                let tagLineIdx = i;
                let tagRawLine = rawLine;
                if (gtIdx === -1) {
                    // 次の行にまたがる複数行タグのルックアヘッド走査
                    let multilineContent = line.substring(ltIdx + 1);
                    let foundGtInNext = false;
                    let foundGtLineIdx = -1;
                    let foundGtCol = -1;

                    if (!multilineContent.includes('<')) {
                        let curQuote = quoteChar;
                        for (let nextI = i + 1; nextI < lines.length; nextI++) {
                            const nextRaw = lines[nextI];
                            let nextGt = -1;
                            for (let k = 0; k < nextRaw.length; k++) {
                                const ch = nextRaw[k];
                                if (curQuote) {
                                    if (ch === curQuote) curQuote = null;
                                } else {
                                    if (ch === '"' || ch === "'") {
                                        curQuote = ch;
                                    } else if (ch === '>') {
                                        nextGt = k;
                                        break;
                                    } else if (ch === '<') {
                                        break;
                                    }
                                }
                            }
                            if (nextGt !== -1) {
                                multilineContent += ' ' + nextRaw.substring(0, nextGt);
                                foundGtInNext = true;
                                foundGtLineIdx = nextI;
                                foundGtCol = nextGt;
                                break;
                            }
                            if (nextRaw.includes('<')) break;
                            multilineContent += ' ' + nextRaw;
                        }
                    }

                    if (foundGtInNext) {
                        tagContent = multilineContent.trim();
                        i = foundGtLineIdx;
                        line = lines[i];
                        pos = foundGtCol + 1;
                    } else {
                        issues.push(createIssue(
                            i + 1,
                            ltIdx + 1,
                            `HTMLタグの「 < 」に対応する閉じ「 > 」がありません`,
                            `タグの最後に「 > 」を追加してください`,
                            'error',
                            rawLine
                        ));
                        break;
                    }
                } else {
                    tagContent = line.substring(ltIdx + 1, gtIdx).trim();
                    pos = gtIdx + 1;
                }

                if (!tagContent) {
                    issues.push(createIssue(
                        tagLineIdx + 1,
                        ltIdx + 1,
                        `空のHTMLタグ「<>」があります`,
                        `正しいタグ名を入力するか、不要な「<>」を削除してください`,
                        'error',
                        tagRawLine
                    ));
                    continue;
                }
                if (tagContent.startsWith('!')) {
                    if (!/^!doctype\s+html$/i.test(tagContent.trim())) {
                        issues.push(createIssue(
                            tagLineIdx + 1,
                            ltIdx + 1,
                            `DOCTYPE宣言またはコメント「<${tagContent}>」の形式が正しくありません`,
                            `「<!DOCTYPE html>」またはコメント「<!-- ... -->」の形式で記述してください`,
                            'error',
                            tagRawLine
                        ));
                    }
                    continue;
                }

                const isClosing = tagContent.startsWith('/');
                const isSelfClosing = tagContent.endsWith('/');
                const nameMatch = tagContent.replace(/^\//, '').match(/^([a-zA-Z0-9-]+)/);
                if (!nameMatch) {
                    issues.push(createIssue(
                        tagLineIdx + 1,
                        ltIdx + 1,
                        `HTMLタグ「<${tagContent}>」の書き方が正しくありません`,
                        `正しいHTMLタグ名を指定してください`,
                        'error',
                        tagRawLine
                    ));
                    continue;
                }

                const rawTagName = nameMatch[1];
                let tagName = rawTagName.toLowerCase();
                let isUnknownTag = false;
                let inferredKnownTag = null;
                let inferredFromBefore = false;

                // HTMLタグ名のスペルミス検証（カスタム要素のハイフン入りは除外）
                if (!tagName.includes('-') && !KNOWN_HTML_TAGS.has(tagName) && !KNOWN_HTML_TAGS.has(rawTagName)) {
                    isUnknownTag = true;
                    const curTagLine = tagLineIdx + 1;

                    for (const hh of htmlHunks) {
                        if (curTagLine >= Math.max(1, hh.newStart - 1) && curTagLine <= Math.max(hh.anchorLine, hh.newEnd) + 1) {
                            const pool = isClosing ? hh.removedClose : hh.removedOpen;
                            if (pool.length === 1) {
                                inferredKnownTag = pool[0];
                                inferredFromBefore = true;
                                break;
                            } else if (pool.length > 1) {
                                const bestInPool = findClosestInCollection(tagName, pool, 4, COMMON_HTML_TAGS);
                                if (bestInPool) {
                                    inferredKnownTag = bestInPool;
                                    inferredFromBefore = true;
                                    break;
                                }
                            }
                        }
                    }

                    if (!inferredKnownTag) {
                        if (isClosing && tagStack.length > 0) {
                            const topOpen = tagStack[tagStack.length - 1];
                            if (damerauLevenshtein(tagName, topOpen.tag) <= 3 || !hasExactClosingTagAhead(i + 1, topOpen.tag)) {
                                inferredKnownTag = topOpen.tag;
                            }
                        } else if (!isClosing) {
                            inferredKnownTag = inferUnmatchedClosingTagAhead(i, tagName);
                        }
                    }

                    if (!inferredKnownTag) {
                        inferredKnownTag = findClosestInCollection(tagName, KNOWN_HTML_TAGS, 2, COMMON_HTML_TAGS);
                    }

                    let typoHint = 'HTMLタグ名のスペルを確認してください';
                    if (inferredKnownTag) {
                        const sug = `<${isClosing ? '/' : ''}${inferredKnownTag}>`;
                        typoHint = inferredFromBefore
                            ? `編集前は「${sug}」でした。「${sug}」のスペルミスではありませんか？`
                            : `「${sug}」のスペルミスではありませんか？`;
                    }

                    issues.push(createIssue(
                        curTagLine,
                        ltIdx + 2,
                        `HTMLタグ「<${isClosing ? '/' : ''}${rawTagName}>」は存在しないタグ名です`,
                        typoHint,
                        'error',
                        tagRawLine,
                        true
                    ));

                    if (inferredKnownTag && !hasExactClosingTagAhead(i + 1, tagName)) {
                        tagName = inferredKnownTag.toLowerCase();
                    } else if (!isClosing && !hasExactClosingTagAhead(i + 1, tagName)) {
                        continue;
                    }
                }

                // 開始タグの属性チェック（スペルミス・クォート忘れ・重複ID・インラインstyle等）
                if (!isClosing) {
                    const attrPart = tagContent.slice(rawTagName.length).replace(/\/$/, '').trim();
                    if (attrPart) {
                        const attrRegex = /([a-zA-Z_][a-zA-Z0-9_:-]*)\s*(?:(\s*=\s*)(\x22[^\x22]*\x22|\x27[^\x27]*\x27|[^\s\x22\x27=<>\x60]+)?)?/g;
                        let aMatch;
                        while ((aMatch = attrRegex.exec(attrPart)) !== null) {
                            const attrName = aMatch[1];
                            const hasEquals = Boolean(aMatch[2]);
                            const rawAttrVal = aMatch[3];
                            const attrLow = attrName.toLowerCase();

                            if (HTML_ATTR_TYPOS[attrLow]) {
                                const correctAttr = HTML_ATTR_TYPOS[attrLow];
                                issues.push(createIssue(
                                    tagLineIdx + 1,
                                    Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                    `HTML属性「${attrName}」は「${correctAttr}」のスペルミスです`,
                                    `「${correctAttr}="..."」に書き直してください`,
                                    'error',
                                    tagRawLine
                                ));
                            }

                            // タグと属性の組み合わせミス (<script href="...">, <link src="...">, <a src="...">, <img href="...">)
                            if (tagName === 'script' && attrLow === 'href') {
                                issues.push(createIssue(
                                    tagLineIdx + 1,
                                    Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                    `<script>タグでは「href」ではなく「src」属性を使います`,
                                    `<script src="core.js"></script> のように「src="..."」で指定してください`,
                                    'error',
                                    tagRawLine
                                ));
                            } else if ((tagName === 'link' || tagName === 'a') && attrLow === 'src') {
                                issues.push(createIssue(
                                    tagLineIdx + 1,
                                    Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                    `<${tagName}>タグでは「src」ではなく「href」属性を使います`,
                                    `「href="..."」に書き直してください`,
                                    'error',
                                    tagRawLine
                                ));
                            } else if (tagName === 'img' && attrLow === 'href') {
                                issues.push(createIssue(
                                    tagLineIdx + 1,
                                    Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                    `<img>タグでは「href」ではなく「src」属性を使います`,
                                    `「src="..."」に書き直してください`,
                                    'error',
                                    tagRawLine
                                ));
                            }

                            if (hasEquals && rawAttrVal === undefined) {
                                issues.push(createIssue(
                                    tagLineIdx + 1,
                                    Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                    `HTML属性「${attrName}=」の後に値が指定されていません`,
                                    `「${attrName}="..."」のようにダブルクォートで囲んだ値を指定してください`,
                                    'error',
                                    tagRawLine
                                ));
                            } else if (hasEquals && rawAttrVal !== undefined) {
                                // クォートなしで属性値が書かれている場合 (例: id=gameCanvas)
                                if (!((rawAttrVal.startsWith('"') && rawAttrVal.endsWith('"')) || (rawAttrVal.startsWith("'") && rawAttrVal.endsWith("'")))) {
                                    issues.push(createIssue(
                                        tagLineIdx + 1,
                                        Math.max(1, tagRawLine.indexOf(rawAttrVal, ltIdx) + 1),
                                        `HTML属性「${attrName}」の値「${rawAttrVal}」がダブルクォート（"）で囲まれていません`,
                                        `「${attrName}="${rawAttrVal.replace(/["']/g, '')}"」のようにダブルクォート（"）で囲んでください`,
                                        'error',
                                        tagRawLine
                                    ));
                                } else {
                                    const unquotedVal = rawAttrVal.slice(1, -1);
                                    if (attrLow === 'id') {
                                        const trimmedId = unquotedVal.trim();
                                        if (!trimmedId) {
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                                `id属性の値が空（id=""）になっています`,
                                                `固有のid名を指定してください`,
                                                'error',
                                                tagRawLine
                                            ));
                                        } else if (seenHtmlIds.has(trimmedId)) {
                                            const prevLine = seenHtmlIds.get(trimmedId);
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf(trimmedId, ltIdx) + 1),
                                                `HTML内に同じ id="${trimmedId}" が複数回使われています（行 ${prevLine} と重複）`,
                                                `HTMLの id はページ内で1つだけになるように固有の名前を指定してください`,
                                                'error',
                                                tagRawLine
                                            ));
                                        } else {
                                            seenHtmlIds.set(trimmedId, tagLineIdx + 1);
                                        }
                                    } else if ((attrLow === 'src' && tagName !== 'iframe' && !tagContent.includes('image-viewer-img')) || attrLow === 'href') {
                                        if (!unquotedVal.trim()) {
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                                `HTML属性「${attrName}=""」の値が空になっています`,
                                                attrLow === 'href' && tagName === 'link'
                                                    ? `「href="assets/octopus.png"」や「href="style.css"」のように読み込むファイル名を指定してください`
                                                    : `「${attrName}="..."」の中にファイル名やパスを指定してください`,
                                                'error',
                                                tagRawLine
                                            ));
                                        }
                                    } else if (attrLow === 'data-diff') {
                                        const diffVal = unquotedVal.trim();
                                        if (!['easy', 'normal', 'hard'].includes(diffVal)) {
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                                `data-diff属性の値「${unquotedVal}」は正しくありません`,
                                                `"easy"、"normal"、"hard" のいずれかを指定してください`,
                                                'error',
                                                tagRawLine
                                            ));
                                        }
                                    } else if (attrLow === 'data-waves') {
                                        const wavesVal = unquotedVal.trim();
                                        if (!/^[1-9]\d*$/.test(wavesVal) || Number(wavesVal) > 10) {
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                                `data-waves属性の値「${unquotedVal}」には 1〜10 の整数を指定してください`,
                                                `例: data-waves="3"`,
                                                'error',
                                                tagRawLine
                                            ));
                                        }
                                    } else if ((attrLow === 'width' || attrLow === 'height') && tagName === 'canvas') {
                                        const dimVal = unquotedVal.trim();
                                        if (!/^[1-9]\d*$/.test(dimVal)) {
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                                `<canvas>の${attrLow}属性「${unquotedVal}」には 1 以上の半角数値を指定してください`,
                                                `単位（pxなど）は付けずに数値のみを指定してください（例: ${attrLow}="480"）`,
                                                'error',
                                                tagRawLine
                                            ));
                                        }
                                    } else if (attrLow === 'style') {
                                        // インライン style="..." のCSSプロパティ・値チェック
                                        const inlineCssBlock = `.inline-style { ${unquotedVal} }`;
                                        const inlineCssIssues = checkCSS(inlineCssBlock, tagLineIdx);
                                        for (const cssIss of inlineCssIssues) {
                                            issues.push(createIssue(
                                                tagLineIdx + 1,
                                                Math.max(1, tagRawLine.indexOf('style', ltIdx) + 1),
                                                `style属性内のCSSエラー: ${cssIss.message}`,
                                                cssIss.hint,
                                                'error',
                                                tagRawLine
                                            ));
                                        }
                                    }
                                }
                            } else if (!hasEquals) {
                                // = がない単独トークン（boolean属性でない場合はイコール抜けや不要な単語の誤入力）
                                if (!VALID_HTML_BOOLEAN_ATTRIBUTES.has(attrLow) && !attrLow.startsWith('data-') && !attrLow.startsWith('aria-')) {
                                    issues.push(createIssue(
                                        tagLineIdx + 1,
                                        Math.max(1, tagRawLine.indexOf(attrName, ltIdx) + 1),
                                        `HTMLタグ内に不正な属性または文字「${attrName}」があります`,
                                        `「${attrName}="..."」のように値を指定するか、不要な文字であれば削除してください`,
                                        'error',
                                        tagRawLine
                                    ));
                                }
                            }
                        }
                    }
                }

                if (VOID_HTML_TAGS.has(tagName) || SVG_SELF_CLOSING_TAGS.has(tagName)) {
                    if (isSelfClosing || VOID_HTML_TAGS.has(tagName)) continue;
                } else if (isSelfClosing) {
                    issues.push(createIssue(
                        tagLineIdx + 1,
                        ltIdx + 1,
                        `<${rawTagName}> タグは「 /> 」で省略して閉じることができません`,
                        tagName === 'script'
                            ? `HTMLのscriptタグは必ず「<script src="core.js"></script>」のように閉じタグ </script> を書いてください`
                            : `「<${rawTagName}>...</${rawTagName}>」のように閉じタグ </${rawTagName}> を記述してください`,
                        'error',
                        tagRawLine
                    ));
                    continue;
                }

                if (!isClosing) {
                    tagStack.push({
                        tag: tagName,
                        rawTag: rawTagName.toLowerCase(),
                        isRecoveredTypo: isUnknownTag,
                        line: i + 1,
                        col: ltIdx + 1,
                        lineText: rawLine
                    });
                    if (tagName === 'script') {
                        const hasSrc = /\bsrc\s*=/i.test(tagContent);
                        const restOfLine = line.substring(pos);
                        const sameLineClose = restOfLine.match(/<\/script\s*>/i);
                        if (sameLineClose) {
                            const inlineJs = restOfLine.substring(0, sameLineClose.index).trim();
                            // Cloudflare や CDN インフラ自動注入スクリプトは構文チェック対象外
                            const isPlatformInjected = /\/cdn-cgi\/|__CF\$cv\$params|cloudflare/i.test(inlineJs);
                            if (inlineJs && !isPlatformInjected) {
                                let jsIssues = []
                                    .concat(checkFullwidthCharacters('inline.js', inlineJs))
                                    .concat(checkUnclosedQuotes('inline.js', inlineJs))
                                    .concat(checkBracketPairs('inline.js', inlineJs))
                                    .concat(checkJavaScriptNativeSyntax(inlineJs, null, false));
                                if (jsIssues.length === 0) {
                                    jsIssues = jsIssues.concat(checkJavaScriptSemanticAndConfigRefs('inline.js', inlineJs));
                                }
                                jsIssues.forEach(item => {
                                    issues.push(createIssue(
                                        i + 1,
                                        ltIdx + 1,
                                        `<script>内のエラー: ${item.message}`,
                                        item.hint,
                                        'error',
                                        rawLine
                                    ));
                                });
                            }
                            tagStack.pop();
                            pos += sameLineClose.index + sameLineClose[0].length;
                        } else if (hasSrc) {
                            // src属性があるのに閉じタグがない場合、初心者ミス（<img>と同様に閉じないと思い込む）を親切に案内
                            issues.push(createIssue(
                                i + 1,
                                ltIdx + 1,
                                `<script src="..."> タグが閉じられていません（</script> が抜けています）`,
                                `HTMLのscriptタグは必ず閉じタグが必要です。「${rawLine.trim()}</script>」のように記述してください`,
                                'error',
                                rawLine
                            ));
                            tagStack.pop(); // 後続HTMLの巻き込みを防止
                            continue;
                        } else {
                            inScript = true;
                            if (restOfLine.trim()) {
                                scriptLines = [restOfLine];
                                scriptStartLine = i;
                            } else {
                                scriptLines = [];
                                scriptStartLine = i + 1;
                            }
                            break;
                        }
                    } else if (tagName === 'style') {
                        const restOfLine = line.substring(pos);
                        const sameLineClose = restOfLine.match(/<\/style\s*>/i);
                        if (sameLineClose) {
                            const inlineCss = restOfLine.substring(0, sameLineClose.index).trim();
                            if (inlineCss) {
                                const cssIssues = checkCSS(inlineCss, i);
                                issues.push(...cssIssues);
                            }
                            tagStack.pop();
                            pos += sameLineClose.index + sameLineClose[0].length;
                        } else {
                            inStyle = true;
                            if (restOfLine.trim()) {
                                styleLines = [restOfLine];
                                styleStartLine = i;
                            } else {
                                styleLines = [];
                                styleStartLine = i + 1;
                            }
                            break;
                        }
                    }
                } else {
                    const curCloseLine = i + 1;
                    if (tagStack.length === 0) {
                        let deletedOpenHunk = null;
                        if (!isLineTouched(curCloseLine)) {
                            for (let hIdx = htmlHunks.length - 1; hIdx >= 0; hIdx--) {
                                const hh = htmlHunks[hIdx];
                                const rIdx = hh.removedOpen.indexOf(tagName);
                                if (hh.anchorLine <= curCloseLine && rIdx !== -1) {
                                    deletedOpenHunk = hh;
                                    hh.removedOpen.splice(rIdx, 1);
                                    break;
                                }
                            }
                        }
                        if (deletedOpenHunk) {
                            const cLine = deletedOpenHunk.anchorLine;
                            issues.push(createIssue(
                                cLine,
                                1,
                                `この付近にあった開始タグ <${tagName}> が消えているため、後の </${tagName}>（行 ${curCloseLine}）と対応しなくなっています`,
                                `直前に編集した行 ${cLine} 付近に開始タグ <${tagName}> を補うか確認してください`,
                                'error',
                                lines[cLine - 1] || '',
                                true
                            ));
                        } else if (!isUnknownTag) {
                            issues.push(createIssue(
                                curCloseLine,
                                ltIdx + 1,
                                `対応する開始タグがない閉じタグ </${tagName}> があります`,
                                `<${tagName}> が消えていないか、または余分な </${tagName}> でないか確認してください`,
                                'error',
                                rawLine,
                                isLineTouched(curCloseLine)
                            ));
                        }
                    } else {
                        const top = tagStack[tagStack.length - 1];
                        if (top.tag === tagName || top.rawTag === rawTagName.toLowerCase()) {
                            tagStack.pop();
                        } else {
                            let matchIdx = -1;
                            for (let s = tagStack.length - 1; s >= 0; s--) {
                                if (tagStack[s].tag === tagName) {
                                    matchIdx = s;
                                    break;
                                }
                            }
                            if (matchIdx !== -1) {
                                while (tagStack.length > matchIdx + 1) {
                                    const unclosed = tagStack.pop();
                                    let deletedCloseHunk = null;
                                    if (!isLineTouched(unclosed.line)) {
                                        for (let hIdx = 0; hIdx < htmlHunks.length; hIdx++) {
                                            const hh = htmlHunks[hIdx];
                                            const rIdx = hh.removedClose.indexOf(unclosed.tag);
                                            if (hh.anchorLine >= unclosed.line && hh.anchorLine <= curCloseLine && rIdx !== -1) {
                                                deletedCloseHunk = hh;
                                                hh.removedClose.splice(rIdx, 1);
                                                break;
                                            }
                                        }
                                    }
                                    if (deletedCloseHunk) {
                                        const cLine = deletedCloseHunk.anchorLine;
                                        issues.push(createIssue(
                                            cLine,
                                            1,
                                            `この付近にあった閉じタグ </${unclosed.tag}> が消えているため、行 ${unclosed.line} の <${unclosed.tag}> が閉じられていません`,
                                            `直前に編集した行 ${cLine} 付近に </${unclosed.tag}> を記述してください`,
                                            'error',
                                            lines[cLine - 1] || '',
                                            true
                                        ));
                                    } else if (isLineTouched(unclosed.line) && htmlHunks.some(hh => Math.abs(hh.anchorLine - unclosed.line) <= 1 && hh.removedOpen.includes(tagName))) {
                                        issues.push(createIssue(
                                            unclosed.line,
                                            unclosed.col,
                                            `タグの対応が一致していません（編集前は <${tagName}> でしたが、<${unclosed.tag}> に変わっているため行 ${curCloseLine} の </${tagName}> と対応していません）`,
                                            `行 ${unclosed.line} の <${unclosed.tag}> を <${tagName}> に戻すか確認してください`,
                                            'error',
                                            unclosed.lineText,
                                            true
                                        ));
                                    } else if (!unclosed.isRecoveredTypo) {
                                        issues.push(createIssue(
                                            unclosed.line,
                                            unclosed.col,
                                            `<${unclosed.tag}> タグが閉じられていません（</${unclosed.tag}> が抜けています）`,
                                            `行 ${unclosed.line} の <${unclosed.tag}> に対応する </${unclosed.tag}> を追加してください`,
                                            'error',
                                            unclosed.lineText,
                                            isLineTouched(unclosed.line)
                                        ));
                                    }
                                }
                                tagStack.pop();
                            } else {
                                if (!isLineTouched(curCloseLine) && isLineTouched(top.line)) {
                                    tagStack.pop();
                                    issues.push(createIssue(
                                        top.line,
                                        top.col,
                                        `タグの対応が一致していません（行 ${curCloseLine} の </${tagName}> に対して、ここが <${top.tag}> になっています）`,
                                        `行 ${top.line} を <${tagName}> に修正するか、開始タグと閉じタグの名前を揃えてください`,
                                        'error',
                                        top.lineText,
                                        true
                                    ));
                                } else if (!isLineTouched(curCloseLine)) {
                                    let deletedOpenHunk = null;
                                    for (let hIdx = htmlHunks.length - 1; hIdx >= 0; hIdx--) {
                                        const hh = htmlHunks[hIdx];
                                        const rIdx = hh.removedOpen.indexOf(tagName);
                                        if (hh.anchorLine <= curCloseLine && rIdx !== -1) {
                                            deletedOpenHunk = hh;
                                            hh.removedOpen.splice(rIdx, 1);
                                            break;
                                        }
                                    }
                                    if (deletedOpenHunk) {
                                        const cLine = deletedOpenHunk.anchorLine;
                                        issues.push(createIssue(
                                            cLine,
                                            1,
                                            `この付近にあった開始タグ <${tagName}> が消えているため、後の </${tagName}>（行 ${curCloseLine}）と対応しなくなっています`,
                                            `直前に編集した行 ${cLine} 付近に <${tagName}> を補ってください`,
                                            'error',
                                            lines[cLine - 1] || '',
                                            true
                                        ));
                                    } else if (!isUnknownTag) {
                                        issues.push(createIssue(
                                            curCloseLine,
                                            ltIdx + 1,
                                            `タグの対応が一致していません（<${top.tag}> に対して </${tagName}> で閉じています）`,
                                            `</${top.tag}> で閉じるか、タグ名を確認してください`,
                                            'error',
                                            rawLine,
                                            isLineTouched(curCloseLine)
                                        ));
                                    }
                                } else if (!isUnknownTag) {
                                    issues.push(createIssue(
                                        curCloseLine,
                                        ltIdx + 1,
                                        `タグの対応が一致していません（<${top.tag}> に対して </${tagName}> で閉じています）`,
                                        `</${top.tag}> で閉じるか、タグ名を確認してください`,
                                        'error',
                                        rawLine,
                                        true
                                    ));
                                }
                            }
                        }
                    }
                }
            }
        }

        if (inComment) {
            issues.push(createIssue(
                commentStartLine,
                commentStartCol,
                `HTMLコメント「 <!-- 」が閉じられていません（対応する「 --> 」がありません）`,
                `コメントの終わりに「 --> 」を追加してください`,
                'error',
                lines[commentStartLine - 1] || '',
                isLineTouched(commentStartLine)
            ));
        }

        while (tagStack.length > 0) {
            const unclosed = tagStack.pop();
            if (unclosed.isRecoveredTypo) continue;

            let deletedCloseHunk = null;
            if (!isLineTouched(unclosed.line)) {
                for (let hIdx = 0; hIdx < htmlHunks.length; hIdx++) {
                    const hh = htmlHunks[hIdx];
                    const rIdx = hh.removedClose.indexOf(unclosed.tag);
                    if (hh.anchorLine >= unclosed.line && rIdx !== -1) {
                        deletedCloseHunk = hh;
                        hh.removedClose.splice(rIdx, 1);
                        break;
                    }
                }
            }

            if (deletedCloseHunk) {
                const cLine = deletedCloseHunk.anchorLine;
                issues.push(createIssue(
                    cLine,
                    1,
                    `この付近にあった閉じタグ </${unclosed.tag}> が消えているため、行 ${unclosed.line} の <${unclosed.tag}> が閉じられていません`,
                    `直前に編集した行 ${cLine} 付近に </${unclosed.tag}> を記述してください`,
                    'error',
                    lines[cLine - 1] || '',
                    true
                ));
            } else {
                issues.push(createIssue(
                    unclosed.line,
                    unclosed.col,
                    `<${unclosed.tag}> タグが正しく閉じられていません（</${unclosed.tag}> がありません）`,
                    `行 ${unclosed.line} で開いた <${unclosed.tag}> に対応する </${unclosed.tag}> を追加してください`,
                    'error',
                    unclosed.lineText,
                    isLineTouched(unclosed.line)
                ));
            }
        }

        return issues;
    }

    /**
     * 8. JSON (package.json 等) チェック
     */
    function checkJSON(code) {
        const issues = [];
        const lines = code.split('\n');

        // JSON内でコメントやシングルクォート、末尾カンマが使われていないか行単位で検査
        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            const trimmed = rawLine.trim();
            if (!trimmed) continue;

            if (trimmed.startsWith('//') || trimmed.startsWith('/*')) {
                issues.push(createIssue(
                    i + 1,
                    rawLine.indexOf('/') + 1,
                    `JSONファイルではコメント（// や /* */）は使用できません`,
                    `コメント行を削除してください`,
                    'error',
                    rawLine
                ));
            }

            // 次の有効行が } または ] なのに末尾にカンマがある（トレーリングカンマ）
            if (trimmed.endsWith(',')) {
                for (let j = i + 1; j < lines.length; j++) {
                    const nextTrim = lines[j].trim();
                    if (!nextTrim) continue;
                    if (nextTrim.startsWith('}') || nextTrim.startsWith(']')) {
                        issues.push(createIssue(
                            i + 1,
                            rawLine.lastIndexOf(',') + 1,
                            `JSONでは最後の項目の後ろにカンマ（,）を付けることはできません`,
                            `この行の末尾の「 , 」を削除してください`,
                            'error',
                            rawLine
                        ));
                    }
                    break;
                }
            }
        }

        try {
            JSON.parse(code);
        } catch (err) {
            if (issues.length === 0) {
                const msg = err.message || '';
                let errLine = 1;
                const posMatch = msg.match(/position\s+(\d+)/i);
                if (posMatch) {
                    const pos = parseInt(posMatch[1], 10);
                    errLine = code.substring(0, pos).split('\n').length;
                }
                issues.push(createIssue(
                    errLine,
                    1,
                    `JSONの構文エラーがあります（${msg}）`,
                    `キーと文字列がすべてダブルクォート（" "）で囲まれているか、カンマの位置が正しいか確認してください`,
                    'error',
                    lines[errLine - 1] || ''
                ));
            }
        }

        return issues;
    }

    const JS_BUILTIN_IDENTIFIERS = new Set([
        // JS keywords & literals
        'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete',
        'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if',
        'import', 'in', 'instanceof', 'let', 'new', 'null', 'return', 'super', 'switch', 'this',
        'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield',
        'async', 'await', 'of', 'static', 'get', 'set', 'from', 'as',
        // Standard globals & Browser APIs
        'window', 'document', 'navigator', 'location', 'history', 'screen', 'console', 'performance',
        'localStorage', 'sessionStorage', 'indexedDB', 'crypto', 'caches',
        'Math', 'Date', 'Number', 'String', 'Boolean', 'Object', 'Array', 'Function', 'Symbol', 'BigInt',
        'RegExp', 'Error', 'TypeError', 'ReferenceError', 'SyntaxError', 'RangeError', 'URIError', 'EvalError',
        'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Proxy', 'Reflect', 'JSON', 'Intl',
        'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray',
        'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array',
        'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent',
        'escape', 'unescape', 'eval', 'NaN', 'Infinity', 'globalThis', 'global', 'self', 'top', 'parent', 'frames',
        'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
        'requestIdleCallback', 'cancelIdleCallback', 'queueMicrotask',
        'alert', 'confirm', 'prompt', 'fetch', 'XMLHttpRequest', 'WebSocket', 'Worker', 'BroadcastChannel', 'MessageChannel',
        'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'TouchEvent', 'PointerEvent', 'FocusEvent', 'InputEvent', 'ErrorEvent',
        'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLAudioElement', 'HTMLVideoElement', 'HTMLInputElement',
        'Node', 'Element', 'DocumentFragment', 'Text', 'Comment', 'DOMParser', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver',
        'Image', 'Audio', 'AudioContext', 'webkitAudioContext', 'OfflineAudioContext', 'GainNode', 'OscillatorNode',
        'CanvasRenderingContext2D', 'Path2D', 'ImageData', 'OffscreenCanvas',
        'URL', 'URLSearchParams', 'Blob', 'File', 'FileReader', 'FormData', 'Headers', 'Request', 'Response', 'AbortController',
        'TextEncoder', 'TextDecoder', 'atob', 'btoa', 'structuredClone', ' getComputedStyle', 'getComputedStyle', 'matchMedia',
        'devicePixelRatio', 'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset',
        'scrollTo', 'scrollBy', 'focus', 'blur', 'open', 'close', 'print', 'stop', 'postMessage', 'addEventListener', 'removeEventListener', 'dispatchEvent',
        // Common Node / UMD / Project globals
        'module', 'exports', 'require', '__dirname', '__filename', 'process', 'Buffer',
        'GameConfig', 'Linter', 'StickyScroll', 'arguments'
    ]);

    const CORE_JS_REQUIRED_FUNCTIONS = [
        { name: 'initEnemies', desc: 'インベーダー初期化関数 initEnemies()' },
        { name: 'initBunkers', desc: '防壁初期化関数 initBunkers()' },
        { name: 'resetGame', desc: 'ゲームリセット関数 resetGame()' },
        { name: 'startGame', desc: 'ゲーム開始関数 startGame()' },
        { name: 'pauseGame', desc: '一時停止関数 pauseGame()' },
        { name: 'resumeGame', desc: '再開関数 resumeGame()' },
        { name: 'quitToHome', desc: 'タイトル帰還関数 quitToHome()' },
        { name: 'firePlayerBullet', desc: 'プレイヤー弾発射関数 firePlayerBullet()' },
        { name: 'fireEnemyBullet', desc: '敵弾発射関数 fireEnemyBullet()' },
        { name: 'updateUFO', desc: 'UFO更新関数 updateUFO()' },
        { name: 'update', desc: 'ゲーム更新関数 update()' },
        { name: 'draw', desc: 'ゲーム描画関数 draw()' },
        { name: 'loop', desc: 'メインループ関数 loop()' },
        { name: 'start', desc: '起動関数 start()' },
        { name: 'drawPixelPattern', desc: 'スプライト描画関数 drawPixelPattern()' },
        { name: 'getSprite', desc: 'スプライト取得関数 getSprite()' },
        { name: 'renderHomePreviewSprites', desc: 'ホーム画面プレビュー描画関数 renderHomePreviewSprites()' },
        { name: 'setupHomeUI', desc: 'ホーム画面UI初期化関数 setupHomeUI()' },
        { name: 'setupPauseUI', desc: '一時停止UI初期化関数 setupPauseUI()' },
        { name: 'applyConfigToActiveGame', desc: '設定即時反映関数 applyConfigToActiveGame()' }
    ];

    const BUILTIN_OBJECT_MEMBERS = {
        Math: new Set([
            'abs', 'acos', 'acosh', 'asin', 'asinh', 'atan', 'atan2', 'atanh', 'cbrt', 'ceil',
            'clz32', 'cos', 'cosh', 'exp', 'expm1', 'floor', 'fround', 'hypot', 'imul', 'log',
            'log10', 'log1p', 'log2', 'max', 'min', 'pow', 'random', 'round', 'sign', 'sin',
            'sinh', 'sqrt', 'tan', 'tanh', 'trunc', 'E', 'LN10', 'LN2', 'LOG10E', 'LOG2E', 'PI', 'SQRT1_2', 'SQRT2'
        ]),
        document: new Set([
            'getElementById', 'querySelector', 'querySelectorAll', 'getElementsByClassName',
            'getElementsByTagName', 'getElementsByName', 'createElement', 'createDocumentFragment',
            'createTextNode', 'createComment', 'createEvent', 'addEventListener', 'removeEventListener',
            'dispatchEvent', 'body', 'head', 'documentElement', 'title', 'cookie', 'readyState',
            'activeElement', 'hidden', 'visibilityState', 'hasFocus', 'execCommand', 'write', 'writeln'
        ]),
        console: new Set([
            'log', 'warn', 'error', 'info', 'debug', 'trace', 'dir', 'table', 'time', 'timeEnd',
            'timeLog', 'assert', 'clear', 'count', 'countReset', 'group', 'groupCollapsed', 'groupEnd'
        ]),
        JSON: new Set(['parse', 'stringify']),
        localStorage: new Set(['getItem', 'setItem', 'removeItem', 'clear', 'key', 'length']),
        sessionStorage: new Set(['getItem', 'setItem', 'removeItem', 'clear', 'key', 'length']),
        classList: new Set(['add', 'remove', 'toggle', 'contains', 'replace', 'item', 'entries', 'forEach', 'keys', 'values', 'length', 'value'])
    };

    const VALID_JS_MEMBER_NAMES = new Set([
        // core.js project members
        'AudioContext', 'GameConfig', 'UFO', 'WebSocket', 'abs', 'action', 'active', 'activeElement', 'add',
        'addEventListener', 'alive', 'alpha', 'animFrame', 'apply', 'arcade', 'background', 'bind', 'blur',
        'bonusScore', 'buffer', 'bullet', 'bulletSpeed', 'bunker', 'call', 'checkHit', 'classList',
        'clearRect', 'code', 'col', 'color', 'colors', 'cols', 'complete', 'connect', 'corrode',
        'count', 'createBuffer', 'createBufferSource', 'createGain', 'createOscillator',
        'currentTime', 'damage', 'damageFlashTimer', 'data', 'destination', 'difficulty', 'dir', 'disconnect',
        'display', 'draw', 'drawImage', 'dropAmount', 'dyingTimer', 'enabled', 'enemy', 'exp',
        'exponentialRampToValueAtTime', 'fillRect', 'fillStyle', 'fillText', 'filter',
        'fireInterval', 'floor', 'focus', 'font', 'forEach', 'frequency', 'gain', 'game',
        'getAttribute', 'getChannelData', 'getContext', 'getElementById', 'getElementsByTagName', 'getItem', 'grid',
        'hardHpBoost', 'height', 'hp', 'includes', 'interval', 'isArray', 'isNaN', 'jpg', 'js', 'key', 'left',
        'length', 'linearRampToValueAtTime', 'lives', 'map', 'max', 'maxBullets', 'maxHp', 'maxWaves',
        'min', 'muzzle', 'naturalWidth', 'noPassThrough', 'normal', 'now', 'onmessage', 'onerror', 'onopen', 'onclose', 'padStart',
        'passThroughPlayer', 'pattern', 'pixelSize', 'playBunkerHit', 'playInvaderHit', 'playPlayerHit',
        'playShoot', 'playUFOHit', 'playWalk', 'player', 'playerBlow', 'preventDefault',
        'prevY', 'push', 'querySelectorAll', 'random', 'readyState', 'regenerateEachWave',
        'reloadGameWithNewConfig', 'remove', 'restore', 'resume', 'right', 'round', 'row',
        'rows', 'sampleRate', 'save', 'scale', 'score', 'scoreText', 'scores', 'send', 'setItem',
        'setValueAtTime', 'shoot', 'shootInterval', 'sin', 'size', 'slice', 'sound', 'speed',
        'splice', 'spriteKey', 'spritePattern', 'sprites', 'sqrt', 'src', 'start', 'startUFO',
        'state', 'stop', 'stopPropagation', 'stopUFO', 'style', 'textAlign', 'textBaseline',
        'textContent', 'timer', 'toggle', 'twinkleSpeed', 'type', 'ufo', 'ufoGain', 'ufoOsc',
        'updateLiveSpritePreview', 'vx', 'walkPitches', 'walkStep', 'webkitAudioContext',
        'width', 'wiggleTimer', 'x', 'y', 'vy', 'id', 'className', 'innerHTML', 'innerText',
        'value', 'disabled', 'checked', 'href', 'rel', 'target', 'dataset', 'parentElement',
        'parentNode', 'children', 'childNodes', 'firstChild', 'lastChild', 'nextSibling',
        'previousSibling', 'appendChild', 'removeChild', 'insertBefore', 'replaceChild',
        'cloneNode', 'contains', 'setAttribute', 'removeAttribute', 'hasAttribute',
        'getBoundingClientRect', 'scrollIntoView', 'click', 'submit', 'reset',
        'querySelector', 'createElement', 'close', 'removeItem', 'clear', 'parse', 'stringify',
        // Standard Canvas 2D & Web APIs & Array/String/Number/Object prototype methods
        'strokeRect', 'strokeText', 'measureText', 'beginPath', 'closePath', 'moveTo',
        'lineTo', 'arc', 'arcTo', 'quadraticCurveTo', 'bezierCurveTo', 'rect', 'roundRect',
        'fill', 'stroke', 'clip', 'translate', 'rotate', 'transform', 'setTransform',
        'resetTransform', 'createLinearGradient', 'createRadialGradient', 'createPattern',
        'getImageData', 'putImageData', 'createImageData', 'globalAlpha', 'globalCompositeOperation',
        'lineWidth', 'lineCap', 'lineJoin', 'miterLimit', 'strokeStyle', 'shadowColor',
        'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'imageSmoothingEnabled', 'canvas',
        'concat', 'every', 'fill', 'find', 'findIndex', 'flat', 'flatMap', 'indexOf',
        'join', 'keys', 'lastIndexOf', 'pop', 'reduce', 'reduceRight', 'reverse', 'shift',
        'some', 'sort', 'unshift', 'values', 'entries', 'at', 'charAt', 'charCodeAt',
        'endsWith', 'match', 'matchAll', 'padEnd', 'repeat', 'replace', 'replaceAll',
        'search', 'split', 'startsWith', 'substring', 'substr', 'toLowerCase', 'toUpperCase',
        'trim', 'trimStart', 'trimEnd', 'toString', 'toFixed', 'toPrecision', 'valueOf',
        'hasOwnProperty', 'assign', 'freeze', 'seal', 'create', 'defineProperty', 'fromEntries',
        'log', 'warn', 'error', 'info', 'debug', 'PI', 'ceil', 'cos', 'tan', 'atan2', 'pow',
        'sign', 'trunc', 'hypot', 'postMessage', 'location', 'reload', 'href', 'origin',
        'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash', 'navigator',
        'userAgent', ' innerWidth', 'innerHeight', 'devicePixelRatio', 'requestAnimationFrame',
        'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
        'display', 'visibility', 'opacity', 'transform', 'transition', 'backgroundColor',
        'borderColor', 'color', 'width', 'height', 'top', 'left', 'right', 'bottom',
        'margin', 'padding', 'zIndex', 'cursor', 'pointerEvents', 'overflow', 'fontSize',
        'fontFamily', 'fontWeight', 'textShadow', 'boxShadow', 'border', 'borderRadius',
        'tagName', 'isContentEditable', 'closest'
    ]);

    const VALID_DOM_EVENT_NAMES = new Set([
        'click', 'dblclick', 'mousedown', 'mouseup', 'mousemove', 'mouseenter', 'mouseleave',
        'mouseover', 'mouseout', 'contextmenu', 'wheel', 'keydown', 'keyup', 'keypress',
        'touchstart', 'touchend', 'touchmove', 'touchcancel', 'pointerdown', 'pointerup',
        'pointermove', 'pointerenter', 'pointerleave', 'pointercancel', 'focus', 'blur',
        'focusin', 'focusout', 'change', 'input', 'submit', 'reset', 'load', 'unload',
        'beforeunload', 'resize', 'scroll', 'error', 'message', 'DOMContentLoaded',
        'visibilitychange', 'pageshow', 'pagehide', 'popstate', 'animationstart', 'animationend', 'animationiteration',
        'transitionstart', 'transitionend', 'ended', 'play', 'pause'
    ]);

    /**
     * JSコードから文字列・テンプレートリテラル・正規表現・コメントを空白置換する（行・列番号を完全保持）
     */
    function stripJsCommentsAndLiterals(code) {
        let stripped = '';
        let i = 0;
        const len = code.length;
        let lastTokenChar = '';
        let lastWord = '';

        function consumeTemplateLiteral() {
            stripped += ' ';
            i++;
            while (i < len && code[i] !== '`') {
                if (code[i] === '\\') {
                    stripped += '  ';
                    i += 2;
                    continue;
                }
                if (code[i] === '$' && code[i + 1] === '{') {
                    stripped += '  ';
                    i += 2;
                    let braceDepth = 1;
                    let exprLastChar = '{';
                    while (i < len && braceDepth > 0) {
                        if (code[i] === '{') {
                            braceDepth++;
                            stripped += '{';
                            exprLastChar = '{';
                            i++;
                        } else if (code[i] === '}') {
                            braceDepth--;
                            if (braceDepth === 0) {
                                stripped += ' ';
                                i++;
                                break;
                            }
                            stripped += '}';
                            exprLastChar = '}';
                            i++;
                        } else if (code[i] === '`') {
                            consumeTemplateLiteral();
                            exprLastChar = '`';
                        } else if (code[i] === '"' || code[i] === "'") {
                            const sq = code[i];
                            stripped += ' ';
                            i++;
                            while (i < len && code[i] !== sq && code[i] !== '\n') {
                                if (code[i] === '\\') { stripped += '  '; i += 2; continue; }
                                stripped += ' ';
                                i++;
                            }
                            if (i < len && code[i] === sq) { stripped += ' '; i++; }
                            exprLastChar = sq;
                        } else if (code[i] === '/' && code[i + 1] !== '/' && code[i + 1] !== '*' && '=(,:;[!?&|+-*~^%<>/{};'.includes(exprLastChar)) {
                            stripped += ' ';
                            i++;
                            let inCC = false;
                            while (i < len && code[i] !== '\n') {
                                if (code[i] === '\\') { stripped += '  '; i += 2; continue; }
                                if (code[i] === '[') inCC = true;
                                else if (code[i] === ']') inCC = false;
                                else if (code[i] === '/' && !inCC) {
                                    stripped += ' ';
                                    i++;
                                    while (i < len && /[gimsuy]/.test(code[i])) { stripped += ' '; i++; }
                                    break;
                                }
                                stripped += ' ';
                                i++;
                            }
                            exprLastChar = '/';
                        } else {
                            if (!/\s/.test(code[i])) exprLastChar = code[i];
                            stripped += code[i];
                            i++;
                        }
                    }
                    continue;
                }
                stripped += (code[i] === '\n' ? '\n' : ' ');
                i++;
            }
            if (i < len && code[i] === '`') {
                stripped += ' ';
                i++;
            }
        }

        while (i < len) {
            const ch = code[i];
            const next = code[i + 1];

            if (ch === '/' && next === '/') {
                while (i < len && code[i] !== '\n') {
                    stripped += ' ';
                    i++;
                }
                continue;
            }
            if (ch === '/' && next === '*') {
                stripped += '  ';
                i += 2;
                while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
                    stripped += (code[i] === '\n' ? '\n' : ' ');
                    i++;
                }
                if (i < len) {
                    stripped += '  ';
                    i += 2;
                }
                continue;
            }
            if (ch === '"' || ch === "'") {
                const q = ch;
                stripped += ' ';
                i++;
                while (i < len && code[i] !== q && code[i] !== '\n') {
                    if (code[i] === '\\') {
                        stripped += '  ';
                        i += 2;
                        continue;
                    }
                    stripped += ' ';
                    i++;
                }
                if (i < len && code[i] === q) {
                    stripped += ' ';
                    i++;
                }
                lastTokenChar = q;
                lastWord = '';
                continue;
            }
            if (ch === '`') {
                consumeTemplateLiteral();
                lastTokenChar = '`';
                lastWord = '';
                continue;
            }
            if (ch === '/' && next !== '/' && next !== '*') {
                const regexPrecedingWords = new Set(['return', 'typeof', 'void', 'delete', 'throw', 'case', 'in', 'of', 'instanceof', 'new', 'yield', 'await']);
                if (!lastTokenChar || '=(,:;[!?&|+-*~^%<>/{};'.includes(lastTokenChar) || regexPrecedingWords.has(lastWord)) {
                    stripped += ' ';
                    i++;
                    let inCharClass = false;
                    while (i < len && code[i] !== '\n') {
                        if (code[i] === '\\') {
                            stripped += '  ';
                            i += 2;
                            continue;
                        }
                        if (code[i] === '[') inCharClass = true;
                        else if (code[i] === ']') inCharClass = false;
                        else if (code[i] === '/' && !inCharClass) {
                            stripped += ' ';
                            i++;
                            while (i < len && /[gimsuy]/.test(code[i])) {
                                stripped += ' ';
                                i++;
                            }
                            break;
                        }
                        stripped += ' ';
                        i++;
                    }
                    lastTokenChar = '/';
                    lastWord = '';
                    continue;
                }
            }

            if (/[a-zA-Z0-9_$]/.test(ch)) {
                lastWord += ch;
                lastTokenChar = ch;
            } else if (!/\s/.test(ch)) {
                lastTokenChar = ch;
                lastWord = '';
            }
            stripped += ch;
            i++;
        }
        return stripped;
    }

    /**
     * 8.5 JavaScript (core.js 等) の未定義識別子・関数名タイポ・GameConfigプロパティ参照チェック
     */
    function checkJavaScriptSemanticAndConfigRefs(filename, code, options) {
        const issues = [];
        const lines = code.split('\n');

        const stripped = stripJsCommentsAndLiterals(code);

        // 2. ファイル内の全宣言識別子（var/let/const/function/メソッド/引数/catch/分割代入）を収集
        const declared = new Set(JS_BUILTIN_IDENTIFIERS);
        let m;

        const varDeclRe = /\b(?:var|let|const)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
        while ((m = varDeclRe.exec(stripped)) !== null) declared.add(m[1]);

        if (options && options.allFiles) {
            for (const otherName of Object.keys(options.allFiles)) {
                if (otherName === filename || !otherName.endsWith('.js') || otherName.startsWith('editor/')) continue;
                const entry = options.allFiles[otherName];
                if (!entry || entry.editable === false) continue;
                const otherCode = typeof entry === 'string' ? entry : (entry.content || '');
                if (!otherCode) continue;
                const otherStripped = stripJsCommentsAndLiterals(otherCode);
                const otherFnRe = /\bfunction\s*\*?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
                let om;
                while ((om = otherFnRe.exec(otherStripped)) !== null) declared.add(om[1]);
                const otherClsRe = /\bclass\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
                while ((om = otherClsRe.exec(otherStripped)) !== null) declared.add(om[1]);
                const otherVarRe = /\b(?:var|let|const)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
                while ((om = otherVarRe.exec(otherStripped)) !== null) declared.add(om[1]);
            }
        }

        // カンマ区切りの複数変数宣言 (例: let minC = Infinity, maxC = -Infinity;)
        const commaVarRe = /,\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?:=|;|,|\n)/g;
        while ((m = commaVarRe.exec(stripped)) !== null) declared.add(m[1]);

        const destructDeclRe = /\b(?:var|let|const)\s*[\[{]([^\]}]+)[\]}]\s*=/g;
        while ((m = destructDeclRe.exec(stripped)) !== null) {
            const parts = m[1].split(',');
            for (const p of parts) {
                const sub = p.split(':').pop().split('=')[0].trim().replace(/^\.\.\./, '');
                if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(sub)) declared.add(sub);
            }
        }

        const funcDeclRe = /\bfunction\s*\*?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(([^)]*)\)/g;
        while ((m = funcDeclRe.exec(stripped)) !== null) {
            declared.add(m[1]);
            m[2].split(',').forEach(arg => {
                const cleanArg = arg.split('=')[0].trim().replace(/^\.\.\./, '');
                if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(cleanArg)) declared.add(cleanArg);
            });
        }

        const anonFuncRe = /\bfunction\s*\(([^)]*)\)/g;
        while ((m = anonFuncRe.exec(stripped)) !== null) {
            m[1].split(',').forEach(arg => {
                const cleanArg = arg.split('=')[0].trim().replace(/^\.\.\./, '');
                if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(cleanArg)) declared.add(cleanArg);
            });
        }

        // クラスメソッドおよびオブジェクト短縮メソッド (例: checkHit(rectX, rectY, rectW, rectH) { ... })
        const methodDeclRe = /(?:^|[\n{};,])\s*(?:async\s+|static\s+|get\s+|set\s+)*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(([^()]*)\)\s*\{/g;
        const controlFlowKeywords = new Set(['if', 'for', 'while', 'switch', 'catch', 'function']);
        while ((m = methodDeclRe.exec(stripped)) !== null) {
            const methodName = m[1];
            if (!controlFlowKeywords.has(methodName)) {
                declared.add(methodName);
                m[2].split(',').forEach(arg => {
                    const cleanArg = arg.split('=')[0].trim().replace(/^\.\.\./, '');
                    if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(cleanArg)) declared.add(cleanArg);
                });
            }
        }

        const arrowParenRe = /\(([^()]*)\)\s*=>/g;
        while ((m = arrowParenRe.exec(stripped)) !== null) {
            m[1].split(',').forEach(arg => {
                const cleanArg = arg.split('=')[0].trim().replace(/^\.\.\./, '');
                if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(cleanArg)) declared.add(cleanArg);
            });
        }

        const arrowSingleRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/g;
        while ((m = arrowSingleRe.exec(stripped)) !== null) {
            declared.add(m[1]);
        }

        const catchRe = /\bcatch\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\)/g;
        while ((m = catchRe.exec(stripped)) !== null) {
            declared.add(m[1]);
        }

        const classRe = /\bclass\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
        while ((m = classRe.exec(stripped)) !== null) {
            declared.add(m[1]);
        }

        const strippedLines = stripped.split('\n');

        // 3. 未定義の変数・関数名タイポ・孤立した識別子の検査
        for (let lineIdx = 0; lineIdx < strippedLines.length; lineIdx++) {
            const sLine = strippedLines[lineIdx];
            const rawLine = lines[lineIdx];
            if (!sLine.trim()) continue;

            const idRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g;
            let idM;
            while ((idM = idRe.exec(sLine)) !== null) {
                const name = idM[1];
                const idx = idM.index;

                // 直前が '.'（プロパティアクセス obj.prop）の場合はスキップ
                let prevIdx = idx - 1;
                while (prevIdx >= 0 && /\s/.test(sLine[prevIdx])) prevIdx--;
                if (prevIdx >= 0 && sLine[prevIdx] === '.') continue;
                // 前行末尾が '.' の場合もスキップ
                if (prevIdx < 0 && lineIdx > 0) {
                    const prevLineTrim = strippedLines[lineIdx - 1].trim();
                    if (prevLineTrim.endsWith('.')) continue;
                }

                // 直後が ':'（オブジェクトリテラルのキーやラベル { key: val }）の場合はスキップ（ただし三項演算子 ? a : b は除外）
                let nextIdx = idx + name.length;
                while (nextIdx < sLine.length && /\s/.test(sLine[nextIdx])) nextIdx++;
                if (nextIdx < sLine.length && sLine[nextIdx] === ':') {
                    const beforeSlice = sLine.slice(0, idx);
                    if (!beforeSlice.includes('?')) continue;
                }

                if (!declared.has(name)) {
                    const closest = findClosestInCollection(name, declared, 2);
                    const isCall = nextIdx < sLine.length && sLine[nextIdx] === '(';
                    issues.push(createIssue(
                        lineIdx + 1,
                        idx + 1,
                        isCall
                            ? `関数「${name}()」は定義されていません`
                            : `変数または識別子「${name}」は定義されていません`,
                        closest
                            ? `「${closest}」のスペルミスではありませんか？`
                            : `変数名・関数名のスペルを確認するか、不要な文字であれば削除してください`,
                        'error',
                        rawLine
                    ));
                }
            }
        }

        // 4. core.js および HTMLインラインJS（inline.js）の GameConfig 参照・メンバータイポ・条件式代入・DOMメソッド検証
        const isCoreJs = filename === 'core.js' || filename.endsWith('/core.js');
        const isInlineJs = filename === 'inline.js';

        if (isCoreJs || isInlineJs) {
            // GameConfig のエイリアス変数 (pCfg = GameConfig.player, bCfg = GameConfig.bullet || GameConfig.bunker 等) を追跡
            const activeConfigVarMap = new Map([
                ['pCfg', 'player'],
                ['eCfg', 'enemy'],
                ['bCfg', 'bullet'],
                ['uCfg', 'ufo'],
                ['dCfg', 'display'],
                ['gCfg', 'game'],
                ['sCfg', 'sprites']
            ]);

            const validSections = Object.keys(KNOWN_CONFIG_SCHEMA);

            for (let lineIdx = 0; lineIdx < strippedLines.length; lineIdx++) {
                const sLine = strippedLines[lineIdx];
                const rawLine = lines[lineIdx];
                if (!sLine.trim()) continue;

                if (isCoreJs) {
                    // 行内で const pCfg = ... GameConfig.<sec> または cfg.<sec> が束縛された場合はターゲットセクションを記録
                    // ※ ただし (cfg.enemy && cfg.enemy.colors) のように2階層目のプロパティを代入している場合はセクションエイリアスではない
                    const hasTwoLevelAccess = /\b(?:GameConfig|cfg)\.[a-zA-Z_$][a-zA-Z0-9_$]*\.[a-zA-Z_$][a-zA-Z0-9_$]*/.test(sLine);
                    const lineAliasMatch = !hasTwoLevelAccess && sLine.match(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*[^;]*?\b(?:GameConfig|cfg)\.([a-zA-Z_$][a-zA-Z0-9_$]*)(?![.\[])/);
                    if (lineAliasMatch) {
                        const varName = lineAliasMatch[1];
                        const secName = lineAliasMatch[2];
                        if (KNOWN_CONFIG_SCHEMA[secName]) {
                            activeConfigVarMap.set(varName, secName);
                        }
                    } else if (/\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(?:window\.)?GameConfig\b(?![.\[])/.test(sLine)) {
                        const rootAliasMatch = sLine.match(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(?:window\.)?GameConfig\b(?![.\[])/);
                        if (rootAliasMatch) {
                            activeConfigVarMap.delete(rootAliasMatch[1]);
                        }
                    }

                    // (a) GameConfig.<section> / cfg.<section>（cfg がルートを指しているときのみ）および GameConfig.<section>.<prop> の検証
                    const rootCfgPattern = activeConfigVarMap.has('cfg')
                        ? /\bGameConfig\.([a-zA-Z_$][a-zA-Z0-9_$]*)(?:\.([a-zA-Z_$][a-zA-Z0-9_$]*))?/g
                        : /\b(?:GameConfig|cfg)\.([a-zA-Z_$][a-zA-Z0-9_$]*)(?:\.([a-zA-Z_$][a-zA-Z0-9_$]*))?/g;
                    let gcM;
                    while ((gcM = rootCfgPattern.exec(sLine)) !== null) {
                        const sec = gcM[1];
                        const prop = gcM[2];
                        if (!KNOWN_CONFIG_SCHEMA[sec]) {
                            const closestSec = findClosestInCollection(sec, validSections, 3);
                            issues.push(createIssue(
                                lineIdx + 1,
                                Math.max(1, rawLine.indexOf(sec) + 1),
                                `GameConfig.${sec} という設定カテゴリは config.js に存在しません`,
                                closestSec
                                    ? `「GameConfig.${closestSec}」のスペルミスではありませんか？`
                                    : `有効なセクション名（${validSections.join(', ')}）を指定してください`,
                                'error',
                                rawLine
                            ));
                        } else if (prop && !KNOWN_CONFIG_SCHEMA[sec].includes(prop)) {
                            const closestProp = findClosestInCollection(prop, KNOWN_CONFIG_SCHEMA[sec], 3);
                            issues.push(createIssue(
                                lineIdx + 1,
                                Math.max(1, rawLine.indexOf(prop, rawLine.indexOf(sec)) + 1),
                                `GameConfig.${sec}.${prop} という設定項目は config.js に存在しません`,
                                closestProp
                                    ? `「GameConfig.${sec}.${closestProp}」のスペルミスではありませんか？`
                                    : `GameConfig.${sec} の有効な項目（${KNOWN_CONFIG_SCHEMA[sec].join(', ')}）を指定してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }

                    // (b) pCfg.<prop>, eCfg.<prop> などのエイリアス変数経由のプロパティアクセス検証
                    for (const [varName, secName] of activeConfigVarMap.entries()) {
                        const varPropRe = new RegExp(`\\b${varName}\\.([a-zA-Z_$][a-zA-Z0-9_$]*)`, 'g');
                        let vpM;
                        while ((vpM = varPropRe.exec(sLine)) !== null) {
                            const prop = vpM[1];
                            const allowedProps = KNOWN_CONFIG_SCHEMA[secName];
                            if (allowedProps && !allowedProps.includes(prop)) {
                                const closestProp = findClosestInCollection(prop, allowedProps, 3);
                                issues.push(createIssue(
                                    lineIdx + 1,
                                    Math.max(1, rawLine.indexOf(`${varName}.${prop}`) + varName.length + 2),
                                    `${varName}.${prop}（GameConfig.${secName}.${prop}）という設定項目は存在しません`,
                                    closestProp
                                        ? `「${varName}.${closestProp}」のスペルミスではありませんか？`
                                        : `GameConfig.${secName} の有効な項目（${allowedProps.join(', ')}）を確認してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                }
            }

                // (c) 標準オブジェクト（Math, document, console, JSON, localStorage, classList）および一般オブジェクトの .member タイポ検証
                const dotMemberRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\.\s*([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
                let dmM;
                while ((dmM = dotMemberRe.exec(sLine)) !== null) {
                    const objName = dmM[1];
                    const memName = dmM[2];
                    if (objName === 'GameConfig' || objName === 'cfg' || objName === 'window' || activeConfigVarMap.has(objName)) {
                        continue;
                    }
                    if (BUILTIN_OBJECT_MEMBERS[objName]) {
                        const validSet = BUILTIN_OBJECT_MEMBERS[objName];
                        if (!validSet.has(memName)) {
                            const closestMem = findClosestInCollection(memName, validSet, 3);
                            issues.push(createIssue(
                                lineIdx + 1,
                                Math.max(1, rawLine.indexOf(memName, rawLine.indexOf(objName)) + 1),
                                `「${objName}.${memName}」は存在しないメソッドまたはプロパティです`,
                                closestMem
                                    ? `「${objName}.${closestMem}」のスペルミスではありませんか？`
                                    : `${objName} の正しいメソッド・プロパティ名を確認してください`,
                                'error',
                                rawLine
                            ));
                        }
                    } else if (!VALID_JS_MEMBER_NAMES.has(memName) && !declared.has(memName)) {
                        const maxMemberDist = isCoreJs ? 2 : 1;
                        const closestMem = (isCoreJs || memName.length >= 5)
                            ? findClosestInCollection(memName, VALID_JS_MEMBER_NAMES, maxMemberDist)
                            : null;
                        if (isCoreJs || closestMem) {
                            issues.push(createIssue(
                                lineIdx + 1,
                                Math.max(1, rawLine.lastIndexOf(memName) + 1),
                                `プロパティまたはメソッド「.${memName}」は存在しません`,
                                closestMem
                                    ? `「.${closestMem}」のスペルミスではありませんか？`
                                    : `プロパティ名・メソッド名のスペルを確認してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                }

                // (d) if (...) 条件式内の誤代入（= と == / === の間違い）の検出
                const ifAssignMatch = sLine.match(/\bif\s*\(([^)]*)\)/);
                if (ifAssignMatch) {
                    const cond = ifAssignMatch[1];
                    if (/(?<![=!<>])=(?!=)/.test(cond)) {
                        issues.push(createIssue(
                            lineIdx + 1,
                            Math.max(1, rawLine.indexOf('=', rawLine.indexOf('if')) + 1),
                            `if文の条件式の中で代入「 = 」が使われています（比較は「 === 」または「 == 」を使います）`,
                            `等しいかどうか調べるには「 === 」に書き直してください`,
                            'error',
                            rawLine
                        ));
                    }
                }

                // (e) getContext("2d") および addEventListener("<event>", ...) の文字列引数タイポ検証
                const cleanRaw = stripLineComment(rawLine);
                const ctxMatch = cleanRaw.match(/\.getContext\(\s*["']([^"']*)["']\s*\)/);
                if (ctxMatch && ctxMatch[1] !== '2d' && ctxMatch[1] !== 'webgl' && ctxMatch[1] !== 'webgl2') {
                    issues.push(createIssue(
                        lineIdx + 1,
                        Math.max(1, rawLine.indexOf(ctxMatch[1]) + 1),
                        `getContext("${ctxMatch[1]}") の指定が正しくありません`,
                        `2Dキャンバスを描画するには getContext("2d") と指定してください`,
                        'error',
                        rawLine
                    ));
                }
                const evMatch = cleanRaw.match(/\.addEventListener\(\s*["']([^"']*)["']/);
                if (evMatch && !VALID_DOM_EVENT_NAMES.has(evMatch[1])) {
                    const closestEv = findClosestInCollection(evMatch[1], VALID_DOM_EVENT_NAMES, 3);
                    issues.push(createIssue(
                        lineIdx + 1,
                        Math.max(1, rawLine.indexOf(evMatch[1]) + 1),
                        `addEventListener("${evMatch[1]}") は存在しないイベント名です`,
                        closestEv
                            ? `「"${closestEv}"」のスペルミスではありませんか？`
                            : `正しいイベント名（"click", "keydown", "keyup" など）を指定してください`,
                        'error',
                        rawLine
                    ));
                }

                // (e2) classList.(add|remove|toggle|contains) の引数検証（空白混入・空文字・タイポ検知）
                const classListRegex = /\.classList\.(add|remove|toggle|contains)\s*\(\s*(['"])([^'"]*)\2\s*\)/g;
                let clM;
                while ((clM = classListRegex.exec(cleanRaw)) !== null) {
                    const clMethod = clM[1];
                    const rawCls = clM[3];
                    const cls = rawCls.trim();

                    if (!cls) {
                        issues.push(createIssue(
                            lineIdx + 1,
                            Math.max(1, rawLine.indexOf(clM[0]) + 1),
                            `classList.${clMethod}() に空のクラス名が指定されています`,
                            `有効なクラス名（例: "in-iframe"）を指定してください`,
                            'error',
                            rawLine
                        ));
                        continue;
                    }

                    // 空白文字混入の検知（ブラウザ実行時に DOMException となり画面遷移やスタイルが破壊される）
                    if (/\s/.test(rawCls)) {
                        issues.push(createIssue(
                            lineIdx + 1,
                            Math.max(1, rawLine.indexOf(rawCls) + 1),
                            `classList.${clMethod}("${rawCls}") に空白文字が含まれています`,
                            `classList に渡すクラス名にスペースを含めることはできません。ハイフン「-」等で繋ぐか（例: "in-iframe"）、引数をカンマで分けてください`,
                            'error',
                            rawLine
                        ));
                        continue;
                    }

                    // 既知のDOMクラス名（プロジェクト全体の主要クラス名）
                    const KNOWN_DOM_CLASSES = new Set([
                        'in-iframe', 'transitioning-to-editor', 'active', 'hidden', 'edit-mode',
                        'modal-sprite-cell', 'monaca-error-hud', 'game-top-bar', 'game-container'
                    ]);

                    if (!KNOWN_DOM_CLASSES.has(cls)) {
                        const closestCls = findClosestInCollection(cls, KNOWN_DOM_CLASSES, 2);
                        if (closestCls) {
                            issues.push(createIssue(
                                lineIdx + 1,
                                Math.max(1, rawLine.indexOf(rawCls) + 1),
                                `クラス名「${cls}」は「${closestCls}」のスペルミスです`,
                                `「"${closestCls}"」に修正してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                }
            }

            // (f) core.js の必須トップレベル関数が消されていないか検証
            if (isCoreJs) {
                for (const reqFn of CORE_JS_REQUIRED_FUNCTIONS) {
                    if (!declared.has(reqFn.name)) {
                        const closestFn = findClosestInCollection(reqFn.name, declared, 3);
                        let targetLine = 1;
                        if (closestFn) {
                            for (let k = 0; k < strippedLines.length; k++) {
                                if (new RegExp(`\\bfunction\\s+${closestFn}\\b`).test(strippedLines[k])) {
                                    targetLine = k + 1;
                                    break;
                                }
                            }
                        }
                        issues.push(createIssue(
                            targetLine,
                            1,
                            `core.js 内の必須関数「${reqFn.desc}」が見つかりません`,
                            closestFn
                                ? `関数名「${closestFn}」は「${reqFn.name}」のスペルミスではありませんか？`
                                : `ゲームを動かすために function ${reqFn.name}() が必要です`,
                            'error',
                            lines[targetLine - 1] || ''
                        ));
                    }
                }
            }
        }

        return issues;
    }

    /**
     * 9. ファイル横断（クロスファイル）整合性チェック（セーブ前に全ファイル間の参照・ID・パスを検証）
     * @param {string} filename 現在検査中のファイル名
     * @param {string} code 現在のコード文字列
     * @param {Object} allFiles 全ファイルのマップ { 'index.html': '...', 'config.js': '...', ... }
     */
    function checkCrossFileIssues(filename, code, allFiles) {
        if (!allFiles || typeof allFiles !== 'object') return [];
        const issues = [];
        const lines = code.split('\n');

        // ファイル存在確認ヘルパー（クエリパラメータや相対パス ../ ./ を正規化）
        function resolveProjectPath(baseFile, refPath) {
            if (!refPath) return null;
            let cleanRef = refPath.split('?')[0].split('#')[0].trim();
            if (!cleanRef || /^(https?:|data:|mailto:|javascript:|about:|blob:|\/\/)/i.test(cleanRef)) return null;
            // CDN やクラウドホスティングの予約パス (Cloudflare の /cdn-cgi/ 等) は除外
            if (/^\/?cdn-cgi\//i.test(cleanRef)) return null;
            if (cleanRef.endsWith('/')) cleanRef += 'index.html';

            const baseDir = baseFile.includes('/') ? baseFile.substring(0, baseFile.lastIndexOf('/') + 1) : '';
            const rawCombined = cleanRef.startsWith('/') ? cleanRef.slice(1) : (baseDir + cleanRef);
            const parts = rawCombined.split('/');
            const normalized = [];
            for (const p of parts) {
                if (!p || p === '.') continue;
                if (p === '..') normalized.pop();
                else normalized.push(p);
            }
            return normalized.join('/');
        }

        function fileExistsInProject(resolvedPath) {
            if (!resolvedPath) return true;
            if (Object.prototype.hasOwnProperty.call(allFiles, resolvedPath)) return true;
            return false;
        }

        function findAssetSuggestion(resolvedPath) {
            const allKeys = Object.keys(allFiles);
            if (!resolvedPath.startsWith('assets/') && Object.prototype.hasOwnProperty.call(allFiles, 'assets/' + resolvedPath)) {
                return `先頭に「assets/」が抜けています。「assets/${resolvedPath}」のように指定してください`;
            }
            const closestDirect = findClosestInCollection(resolvedPath, allKeys, 3);
            if (closestDirect) {
                return `「${closestDirect}」のスペルミスではありませんか？ファイル名を確認してください`;
            }
            if (!resolvedPath.startsWith('assets/')) {
                const closestInAssets = findClosestInCollection('assets/' + resolvedPath, allKeys, 3);
                if (closestInAssets) {
                    return `「${closestInAssets}」のスペルミスではありませんか？（assets/ フォルダ内のファイル名を確認してください）`;
                }
            }
            return `プロジェクト内に存在するファイル名（assets/octopus.png など）を指定してください`;
        }

        const getFileContent = (key) => {
            const v = allFiles[key];
            if (typeof v === 'string') return v;
            if (v && typeof v === 'object') return v.content || '';
            return '';
        };

        // HTMLから <!-- ... --> コメントを空白置換（行番号維持）するヘルパー
        const stripHtmlCommentsPreservingLines = (htmlStr) => {
            return htmlStr.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
        };

        // ── A. HTMLファイルの横断チェック (リンク先ファイル存在 & ゲーム必須DOM ID・必須タグ) ──
        if (filename.endsWith('.html')) {
            let configScriptLine = -1;
            let coreScriptLine = -1;
            let styleCssLinkLine = -1;
            let inScript = false;
            let inStyle = false;
            const commentFreeHtml = stripHtmlCommentsPreservingLines(code);
            const commentFreeLines = commentFreeHtml.split('\n');

            for (let i = 0; i < commentFreeLines.length; i++) {
                const rawLine = lines[i];
                const cfLine = commentFreeLines[i];
                if (!cfLine.trim()) continue;

                // <script> や <style> タグ内のインラインコードは HTML 属性チェックから除外
                if (inScript) {
                    if (/<\/script>/i.test(cfLine)) inScript = false;
                    continue;
                }
                if (inStyle) {
                    if (/<\/style>/i.test(cfLine)) inStyle = false;
                    continue;
                }

                // 同一行内に完結するインライン <script>...</script> や <style>...</style> の内容を除去
                let scanLine = cfLine.replace(/<script(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/gi, '');
                scanLine = scanLine.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

                if (/<script\b/i.test(cfLine) && !/<\/script>/i.test(cfLine)) {
                    inScript = true;
                }
                if (/<style\b/i.test(cfLine) && !/<\/style>/i.test(cfLine)) {
                    inStyle = true;
                }

                // src="..." または href="..." の参照先ファイル存在チェック
                const refRegex = /\b(src|href)\s*=\s*["']([^"']+)["']/gi;
                let rMatch;
                while ((rMatch = refRegex.exec(scanLine)) !== null) {
                    const attr = rMatch[1].toLowerCase();
                    const refVal = rMatch[2];
                    const resolved = resolveProjectPath(filename, refVal);

                    // 公知のページ遷移パス（editor/ や ../ 等）は外部ナビゲーションのため除外
                    const isKnownNavPath = (refVal === 'editor/' || refVal === 'editor' || refVal === '../' || refVal === './' || resolved === 'editor/index.html' || resolved === 'index.html');

                    if (resolved && !fileExistsInProject(resolved) && !isKnownNavPath) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(refVal) + 1),
                            `[ファイル横断] ${rMatch[1]}="${refVal}" で指定されたファイル「${resolved}」が見つかりません`,
                            findAssetSuggestion(resolved),
                            'error',
                            rawLine
                        ));
                    }
                    if (resolved === 'config.js' && /<script\b/i.test(scanLine) && attr === 'src') configScriptLine = i + 1;
                    if (resolved === 'core.js' && /<script\b/i.test(scanLine) && attr === 'src') coreScriptLine = i + 1;
                    if (resolved === 'style.css' && /<link\b/i.test(scanLine) && attr === 'href') styleCssLinkLine = i + 1;
                }
            }

            // ルート index.html の場合、core.js が必須とする要素・外部ファイル読み込み・順序を検証
            if (filename === 'index.html') {
                // STEP 1-1: <title> タグの存在・空文字チェック
                const titleMatch = commentFreeHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
                if (!titleMatch) {
                    issues.push(createIssue(
                        1,
                        1,
                        `[ファイル横断] index.html 内に <title>...</title> タグが見つかりません`,
                        `<head> 内に <title>SPACE INVADERS</title> のようにタイトルタグを記述してください`,
                        'error',
                        lines[0] || ''
                    ));
                } else if (!titleMatch[1].trim()) {
                    let titleLine = 1;
                    for (let k = 0; k < commentFreeLines.length; k++) {
                        if (/<title\b/i.test(commentFreeLines[k])) { titleLine = k + 1; break; }
                    }
                    issues.push(createIssue(
                        titleLine,
                        1,
                        `[ファイル横断] <title></title> の中身が空になっています`,
                        `【STEP 1-1】の案内に従って、<title> と </title> の間に好きなゲームタイトルを入力してください`,
                        'error',
                        lines[titleLine - 1] || ''
                    ));
                }

                const htmlIds = new Set();
                const idRegex = /\bid\s*=\s*["']([^"']+)["']/gi;
                let idMatch;
                while ((idMatch = idRegex.exec(commentFreeHtml)) !== null) {
                    htmlIds.add(idMatch[1].trim());
                }

                const requiredIds = [
                    { id: 'gameCanvas', desc: 'ゲーム画面を描画する <canvas id="gameCanvas">' },
                    { id: 'start-overlay', desc: 'ホーム画面オーバーレイ (id="start-overlay")' },
                    { id: 'btn-game-start', desc: 'ゲーム開始ボタン (id="btn-game-start")' },
                    { id: 'diff-options', desc: '難易度選択ボタン群 (id="diff-options")' },
                    { id: 'wave-options', desc: 'WAVE数選択ボタン群 (id="wave-options")' },
                    { id: 'home-hiscore', desc: 'ハイスコア表示 (id="home-hiscore")' },
                    { id: 'pause-overlay', desc: '一時停止オーバーレイ (id="pause-overlay")' },
                    { id: 'btn-quick-pause', desc: '一時停止ボタン (id="btn-quick-pause")' },
                    { id: 'preview-ufo', desc: 'UFOプレビュー用キャンバス (id="preview-ufo")' },
                    { id: 'preview-squid', desc: 'SQUIDプレビュー用キャンバス (id="preview-squid")' },
                    { id: 'preview-crab', desc: 'CRABプレビュー用キャンバス (id="preview-crab")' },
                    { id: 'preview-octopus', desc: 'OCTOPUSプレビュー用キャンバス (id="preview-octopus")' },
                    { id: 'preview-player', desc: 'PLAYERプレビュー用キャンバス (id="preview-player")' },
                    { id: 'pause-menu-box', desc: 'ポーズメニュー枠 (id="pause-menu-box")' },
                    { id: 'pause-hud-box', desc: 'ポーズHUD枠 (id="pause-hud-box")' },
                    { id: 'btn-pause-edit', desc: '改造画面移動ボタン (id="btn-pause-edit")' },
                    { id: 'btn-pause-quit', desc: 'タイトルへ戻るボタン (id="btn-pause-quit")' },
                    { id: 'btn-hud-resume', desc: 'ゲーム再開ボタン (id="btn-hud-resume")' },
                    { id: 'btn-hud-quit', desc: 'HUD終了ボタン (id="btn-hud-quit")' },
                    { id: 'game-container', desc: 'ゲーム外枠コンテナ (id="game-container")' },
                    { id: 'game-top-bar', desc: '上部バー (id="game-top-bar")' },
                    { id: 'btn-goto-editor', desc: 'コード改造ボタン (id="btn-goto-editor")' }
                ];

                for (const req of requiredIds) {
                    if (!htmlIds.has(req.id)) {
                        const closestId = findClosestInCollection(req.id, htmlIds, 3);
                        let targetLine = 1;
                        if (closestId) {
                            for (let k = 0; k < lines.length; k++) {
                                if (lines[k].includes(closestId)) {
                                    targetLine = k + 1;
                                    break;
                                }
                            }
                        } else {
                            for (let k = 0; k < lines.length; k++) {
                                if (lines[k].includes(req.id)) {
                                    targetLine = k + 1;
                                    break;
                                }
                            }
                        }
                        issues.push(createIssue(
                            targetLine,
                            1,
                            `[ファイル横断] core.js が使用する ${req.desc} が index.html 内に見つかりません`,
                            closestId
                                ? `行 ${targetLine} の id="${closestId}" は id="${req.id}" のスペルミスではありませんか？`
                                : `index.html 内の id="${req.id}" を持つ要素が消去またはコメントアウトされていないか確認してください`,
                            'error',
                            lines[targetLine - 1] || ''
                        ));
                    }
                }

                if (configScriptLine === -1) {
                    let targetLine = -1;
                    for (let k = 0; k < lines.length; k++) {
                        if (lines[k].includes('config.js') || lines[k].includes('設定ファイル')) {
                            targetLine = Math.min(lines.length, k + 2);
                            break;
                        }
                    }
                    if (targetLine === -1) {
                        for (let k = lines.length - 1; k >= 0; k--) {
                            if (lines[k].includes('</body>')) {
                                targetLine = k + 1;
                                break;
                            }
                        }
                        if (targetLine === -1) targetLine = lines.length;
                    }
                    issues.push(createIssue(
                        targetLine,
                        1,
                        `[ファイル横断] index.html 内で config.js が読み込まれていません`,
                        `<body> の最後に <script src="config.js"></script> を記述してください`,
                        'error',
                        lines[targetLine - 1] || ''
                    ));
                }
                if (coreScriptLine === -1) {
                    let targetLine = -1;
                    // 【STEP 1-3】の案内コメント行（ゲームの心臓 / core.js）を探す
                    for (let k = 0; k < lines.length; k++) {
                        const l = lines[k];
                        if (l.includes('<!--') && (l.includes('STEP 1-3') || l.includes('ゲームの心臓') || l.includes('core.js'))) {
                            targetLine = Math.min(lines.length, k + 2);
                            break;
                        }
                    }
                    if (targetLine === -1) {
                        if (configScriptLine !== -1) {
                            targetLine = Math.min(lines.length, configScriptLine + 1);
                        } else {
                            for (let k = lines.length - 1; k >= 0; k--) {
                                if (lines[k].includes('</body>')) {
                                    targetLine = k + 1;
                                    break;
                                }
                            }
                            if (targetLine === -1) targetLine = lines.length;
                        }
                    }
                    issues.push(createIssue(
                        targetLine,
                        1,
                        `[ファイル横断] index.html 内で core.js が読み込まれていません`,
                        `【STEP 1-3】（行 ${targetLine > 1 ? targetLine - 1 : targetLine} 付近）の案内に従って、<script src="core.js"></script> を記述してください`,
                        'error',
                        lines[targetLine - 1] || ''
                    ));
                }
                if (styleCssLinkLine === -1) {
                    let targetLine = 1;
                    for (let k = 0; k < lines.length; k++) {
                        if (lines[k].includes('style.css')) {
                            targetLine = k + 1;
                            break;
                        }
                        if (lines[k].includes('</head>')) {
                            targetLine = k + 1;
                            break;
                        }
                    }
                    issues.push(createIssue(
                        targetLine,
                        1,
                        `[ファイル横断] index.html 内で style.css が読み込まれていません`,
                        `<head> 内に <link rel="stylesheet" href="style.css"> を記述してください`,
                        'error',
                        lines[targetLine - 1] || ''
                    ));
                }

                if (configScriptLine !== -1 && coreScriptLine !== -1 && configScriptLine > coreScriptLine) {
                    issues.push(createIssue(
                        coreScriptLine,
                        1,
                        `[ファイル横断] core.js が config.js より先に読み込まれています`,
                        `<script src="config.js"></script> を <script src="core.js"></script> より上の行に配置してください`,
                        'error',
                        lines[coreScriptLine - 1] || ''
                    ));
                }

                // シームレス画面遷移スクリプトの必須検証（エディタ連携用 in-iframe / transitioning-to-editor）
                const hasInIframeScript = /classList\.(add|toggle)\(\s*['"]in-iframe['"]\s*\)/.test(commentFreeHtml);
                if (!hasInIframeScript) {
                    let targetLine = 1;
                    let foundTypo = null;
                    const typoMatch = commentFreeHtml.match(/classList\.(?:add|toggle)\(\s*['"]([^'"]+)['"]\s*\)/);
                    if (typoMatch) {
                        const cand = typoMatch[1];
                        if (cand !== 'in-iframe' && (cand.includes('ifrae') || cand.includes('ifra') || cand.includes('iframe') || findClosestInCollection(cand, ['in-iframe'], 2))) {
                            foundTypo = cand;
                        }
                    }
                    for (let k = 0; k < lines.length; k++) {
                        if (lines[k].includes('in-iframe') || (foundTypo && lines[k].includes(foundTypo)) || lines[k].includes('シームレス画面遷移')) {
                            targetLine = k + 1;
                            break;
                        }
                    }
                    if (targetLine === 1) {
                        for (let k = lines.length - 1; k >= 0; k--) {
                            if (lines[k].includes('</body>')) { targetLine = k + 1; break; }
                        }
                    }
                    issues.push(createIssue(
                        targetLine,
                        1,
                        foundTypo
                            ? `[ファイル横断] クラス名「${foundTypo}」はエディタプレビュー用クラス「in-iframe」のスペルミスです`
                            : `[ファイル横断] index.html 内にエディタプレビュー用クラス「in-iframe」を付与するスクリプト（document.body.classList.add('in-iframe')）が見つかりません`,
                        `エディタのプレビュー表示を正常に動作させるため、<script> 内で document.body.classList.add('in-iframe'); を記述してください`,
                        'error',
                        lines[targetLine - 1] || ''
                    ));
                }
            }
        }

        // ── B. CSSファイルの横断チェック (url(...) の存在確認 & HTML/JS との ID/クラス整合性) ──
        if (filename.endsWith('.css')) {
            // 1. url(...) 参照先の存在チェック
            for (let i = 0; i < lines.length; i++) {
                const rawLine = lines[i];
                const urlRegex = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
                let uMatch;
                while ((uMatch = urlRegex.exec(rawLine)) !== null) {
                    const refUrl = uMatch[1].trim();
                    const resolved = resolveProjectPath(filename, refUrl);
                    if (resolved && !fileExistsInProject(resolved)) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(refUrl) + 1),
                            `[ファイル横断] CSSの url("${refUrl}") で指定された画像ファイルが見つかりません`,
                            findAssetSuggestion(resolved),
                            'error',
                            rawLine
                        ));
                    }
                }
            }

            // 2. style.css の ID / クラスセレクタが index.html / core.js に存在するか横断チェック（@media 内も含む）
            if (filename === 'style.css' && allFiles['index.html']) {
                const knownIds = new Set([
                    'monaca-error-hud', 'arcade-home-container', 'diff-guide-text',
                    'start-btn-sub', 'arcade-start-hint', 'bunker-options'
                ]);
                const knownClasses = new Set([
                    // JSで動的に付与されるHUDやUIモック用クラス・ID
                    'hidden', 'active', 'edit-mode', 'is-standby', 'in-iframe', 'transitioning-to-editor',
                    'diff-guide-row', 'diff-guide-icon', 'diff-guide-msg',
                    'modal-sprite-cell', 'dot-modal-overlay', 'dot-modal-box', 'dot-modal-header',
                    'dot-modal-title', 'dot-modal-close', 'dot-modal-toolbar', 'modal-sym-label',
                    'modal-btn', 'dot-modal-body', 'modal-grid-wrap', 'modal-sprite-grid',
                    'modal-preview-box', 'modal-preview-title', 'modal-size-info', 'dot-modal-footer',
                    'modal-btn-apply', 'modal-btn-copy',
                    'monaca-error-hud', 'monaca-hud-badge', 'hud-badge-dot',
                    'hud-badge-title', 'hud-badge-line', 'monaca-hud-body', 'monaca-hud-title',
                    'monaca-hud-msg', 'monaca-hud-hint', 'monaca-hud-footer',
                    'editor-transition-mock', 'mock-header', 'mock-brand', 'mock-body',
                    'mock-sidebar', 'mock-item', 'mock-dot', 'mock-editor', 'mock-tabs',
                    'mock-tab', 'mock-code', 'mock-line-nums', 'mock-code-lines', 'mock-code-bar'
                ]);

                const htmlText = stripHtmlCommentsPreservingLines(getFileContent('index.html'));
                // core.js および index.html のインラインスクリプト両方から classList / className 参照を動的収集
                const jsText = getFileContent('core.js') + '\n' + htmlText;

                let m;
                const htmlIdRe = /\bid\s*=\s*["']([^"']+)["']/gi;
                while ((m = htmlIdRe.exec(htmlText)) !== null) knownIds.add(m[1].trim());

                const htmlClassRe = /\bclass\s*=\s*["']([^"']+)["']/gi;
                while ((m = htmlClassRe.exec(htmlText)) !== null) {
                    m[1].split(/\s+/).forEach(c => { if (c) knownClasses.add(c.trim()); });
                }

                const jsClassRe = /classList\.(?:add|remove|toggle|contains)\(\s*["']([^"']+)["']/g;
                while ((m = jsClassRe.exec(jsText)) !== null) knownClasses.add(m[1].trim());

                const jsClassNameRe = /className\s*=\s*["']([^"']+)["']/g;
                while ((m = jsClassNameRe.exec(jsText)) !== null) {
                    m[1].split(/\s+/).forEach(c => { if (c) knownClasses.add(c.trim()); });
                }

                // CSS内のセレクタ行から #id と .class を抽出して照合
                let inComment = false;
                let depth = 0;
                let inAtMedia = false;
                let atMediaBaseDepth = 0;
                for (let i = 0; i < lines.length; i++) {
                    const rawLine = lines[i];
                    let line = rawLine;
                    if (inComment) {
                        const cIdx = line.indexOf('*/');
                        if (cIdx !== -1) {
                            inComment = false;
                            line = line.substring(cIdx + 2);
                        } else continue;
                    }
                    line = line.replace(/\/\*[\s\S]*?\*\//g, '');
                    if (line.includes('/*')) {
                        inComment = true;
                        line = line.substring(0, line.indexOf('/*'));
                    }

                    const trimmed = line.trim();
                    if (!trimmed) continue;

                    if (trimmed.startsWith('@media') && trimmed.includes('{')) {
                        inAtMedia = true;
                        atMediaBaseDepth = depth + 1;
                    }

                    const isSelectorContext = (depth === 0 && !trimmed.startsWith('@')) || (inAtMedia && depth === atMediaBaseDepth && !trimmed.startsWith('@') && !trimmed.startsWith('}'));
                    if (isSelectorContext) {
                        const selPart = trimmed.includes('{') ? trimmed.substring(0, trimmed.indexOf('{')) : trimmed;
                        // セレクタ内の #id 検査
                        const idSelRe = /#([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
                        let idM;
                        while ((idM = idSelRe.exec(selPart)) !== null) {
                            const idName = idM[1];
                            if (!knownIds.has(idName)) {
                                const closestId = findClosestInCollection(idName, knownIds, 3);
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf('#' + idName) + 1),
                                    closestId
                                        ? `[ファイル横断] CSSセレクタ「#${idName}」は index.html 内の「#${closestId}」のスペルミスです`
                                        : `[ファイル横断] CSSセレクタ「#${idName}」に対応する id="${idName}" が index.html 内に存在しません`,
                                    closestId
                                        ? `「#${closestId}」に修正してください（index.html には id="${closestId}" が定義されています）`
                                        : `index.html 内の id 名と一致しているか確認してください`,
                                    'error',
                                    rawLine
                                ));
                            }
                        }

                        // セレクタ内の .class 検査
                        const classSelRe = /\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
                        let clsM;
                        while ((clsM = classSelRe.exec(selPart)) !== null) {
                            const clsName = clsM[1];
                            if (!knownClasses.has(clsName)) {
                                const closestCls = findClosestInCollection(clsName, knownClasses, 3);
                                issues.push(createIssue(
                                    i + 1,
                                    Math.max(1, rawLine.indexOf('.' + clsName) + 1),
                                    closestCls
                                        ? `[ファイル横断] CSSセレクタ「.${clsName}」は index.html 内の「.${closestCls}」のスペルミスです`
                                        : `[ファイル横断] CSSセレクタ「.${clsName}」に対応する class="${clsName}" が index.html 内に存在しません`,
                                    closestCls
                                        ? `「.${closestCls}」に修正してください（HTML側には class="${closestCls}" が使われています）`
                                        : `index.html 内の class 名と一致しているか確認してください`,
                                    'error',
                                    rawLine
                                ));
                            }
                        }
                    }

                    for (let c = 0; c < trimmed.length; c++) {
                        if (trimmed[c] === '{') depth++;
                        else if (trimmed[c] === '}') {
                            depth = Math.max(0, depth - 1);
                            if (inAtMedia && depth < atMediaBaseDepth) {
                                inAtMedia = false;
                            }
                        }
                    }
                }
            }
        }

        // ── C. core.js の横断チェック (index.html のDOM ID/クラス参照 & スプライト名 & アセットパス整合性) ──
        if (filename === 'core.js' && allFiles['index.html']) {
            const htmlText = stripHtmlCommentsPreservingLines(getFileContent('index.html'));
            const htmlIds = new Set([
                'monaca-error-hud', 'btn-left', 'btn-right', 'btn-fire', 'btn-sound',
                'arcade-home-container', 'diff-guide-text', 'start-btn-sub', 'arcade-start-hint', 'bunker-options'
            ]);
            const htmlClasses = new Set([
                'in-iframe', 'hidden', 'active', 'edit-mode', 'transitioning-to-editor',
                'is-standby', 'diff-guide-row', 'diff-guide-icon', 'diff-guide-msg',
                'modal-sprite-cell', 'monaca-error-hud'
            ]);

            let m;
            const idRegex = /\bid\s*=\s*["']([^"']+)["']/gi;
            while ((m = idRegex.exec(htmlText)) !== null) {
                htmlIds.add(m[1].trim());
            }
            const classRegex = /\bclass\s*=\s*["']([^"']+)["']/gi;
            while ((m = classRegex.exec(htmlText)) !== null) {
                m[1].split(/\s+/).forEach(c => { if (c) htmlClasses.add(c.trim()); });
            }

            for (let i = 0; i < lines.length; i++) {
                const rawLine = lines[i];
                const clean = stripLineComment(rawLine);

                // getElementById("...") の検証
                const getElemRe = /document\.getElementById\(\s*["']([^"']+)["']\s*\)/g;
                let geM;
                while ((geM = getElemRe.exec(clean)) !== null) {
                    const targetId = geM[1];
                    if (!htmlIds.has(targetId)) {
                        const closestId = findClosestInCollection(targetId, htmlIds, 3);
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(targetId) + 1),
                            `[ファイル横断] document.getElementById("${targetId}") に対応する id="${targetId}" が index.html にありません`,
                            closestId
                                ? `index.html 内の id="${closestId}" のスペルミスか、index.html 側で id が変更されています`
                                : `index.html 側に id="${targetId}" の要素が存在するか確認してください`,
                            'error',
                            rawLine
                        ));
                    }
                }

                // drawToCanvas("canvasId", "spriteKey", ...) の検証
                const drawCanvasRe = /\bdrawToCanvas\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/g;
                let dcM;
                while ((dcM = drawCanvasRe.exec(clean)) !== null) {
                    const cId = dcM[1];
                    const spKey = dcM[2];
                    if (!htmlIds.has(cId)) {
                        const closestId = findClosestInCollection(cId, htmlIds, 3);
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(cId) + 1),
                            `[ファイル横断] drawToCanvas("${cId}", ...) に対応する <canvas id="${cId}"> が index.html にありません`,
                            closestId
                                ? `「"${closestId}"」のスペルミスではありませんか？`
                                : `index.html 内のプレビュー用 canvas の id を確認してください`,
                            'error',
                            rawLine
                        ));
                    }
                    if (!KNOWN_CONFIG_SCHEMA.sprites.includes(spKey)) {
                        const closestSp = findClosestInCollection(spKey, KNOWN_CONFIG_SCHEMA.sprites, 3);
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(spKey) + 1),
                            `[ファイル横断] drawToCanvas のスプライト名「"${spKey}"」は config.js の sprites に存在しません`,
                            closestSp
                                ? `「"${closestSp}"」のスペルミスではありませんか？`
                                : `有効なスプライト名（${KNOWN_CONFIG_SCHEMA.sprites.join(', ')}）を指定してください`,
                            'error',
                            rawLine
                        ));
                    }
                }

                // "assets/..." ファイルパス文字列の存在検証
                const assetStrRe = /["'](assets\/[^"']+)["']/g;
                let asM;
                while ((asM = assetStrRe.exec(clean)) !== null) {
                    const assetPath = asM[1];
                    if (!fileExistsInProject(assetPath)) {
                        issues.push(createIssue(
                            i + 1,
                            Math.max(1, rawLine.indexOf(assetPath) + 1),
                            `[ファイル横断] core.js 内の画像パス「"${assetPath}"」が見つかりません`,
                            findAssetSuggestion(assetPath),
                            'error',
                            rawLine
                        ));
                    }
                }

                // querySelector / querySelectorAll("#id .class") の検証
                const qsRe = /querySelector(?:All)?\(\s*["']([^"']+)["']\s*\)/g;
                let qsM;
                while ((qsM = qsRe.exec(clean)) !== null) {
                    const selector = qsM[1];
                    const selIdRe = /#([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
                    let siM;
                    while ((siM = selIdRe.exec(selector)) !== null) {
                        const idName = siM[1];
                        if (!htmlIds.has(idName)) {
                            const closestId = findClosestInCollection(idName, htmlIds, 3);
                            issues.push(createIssue(
                                i + 1,
                                Math.max(1, rawLine.indexOf('#' + idName) + 1),
                                `[ファイル横断] セレクタ「#${idName}」に対応する id="${idName}" が index.html にありません`,
                                closestId
                                    ? `「#${closestId}」のスペルミスではありませんか？`
                                    : `index.html 側に id="${idName}" の要素が存在するか確認してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                    const selClsRe = /\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
                    let scM;
                    while ((scM = selClsRe.exec(selector)) !== null) {
                        const clsName = scM[1];
                        if (!htmlClasses.has(clsName)) {
                            const closestCls = findClosestInCollection(clsName, htmlClasses, 3);
                            issues.push(createIssue(
                                i + 1,
                                Math.max(1, rawLine.indexOf('.' + clsName) + 1),
                                `[ファイル横断] セレクタ「.${clsName}」に対応する class="${clsName}" が index.html にありません`,
                                closestCls
                                    ? `「.${closestCls}」のスペルミスではありませんか？`
                                    : `index.html 側に class="${clsName}" の要素が存在するか確認してください`,
                                'error',
                                rawLine
                            ));
                        }
                    }
                }
            }
        }

        return issues;
    }

    /**
     * 10. 未復元箇所 (TODO) の警告検知
     */
    function checkTodoWarnings(code) {
        const warnings = [];
        const lines = code.split('\n');

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (line.includes('TODO')) {
                warnings.push(createIssue(
                    i + 1,
                    line.indexOf('TODO') + 1,
                    `未復元の箇所 (TODO) があります`,
                    `この行の設定値を確認して、指示に従って数値を入力してみましょう`,
                    'warning',
                    line
                ));
            }
        }

        return warnings;
    }

    /**
     * 11. baselineCode との差分による成立性チェック（削除された関数・定義への参照切れ検知）
     */
    function checkBaselineIntegrity(filename, code, options, diffInfo) {
        if (!options || !options.baselineCode || !filename.endsWith('.js')) return [];
        if (options.baselineCode === code) return [];

        const issues = [];
        const lines = code.split('\n');
        const baseStripped = stripJsCommentsAndLiterals(options.baselineCode);
        const curStripped = stripJsCommentsAndLiterals(code);

        function collectTopDefs(stripped) {
            const defs = new Map();
            const fnRe = /\bfunction\s*\*?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
            let m;
            while ((m = fnRe.exec(stripped)) !== null) {
                const name = m[1];
                if (!defs.has(name)) {
                    const line = stripped.slice(0, m.index).split('\n').length;
                    defs.set(name, { kind: 'function', line });
                }
            }
            const clsRe = /\bclass\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g;
            while ((m = clsRe.exec(stripped)) !== null) {
                const name = m[1];
                if (!defs.has(name)) {
                    const line = stripped.slice(0, m.index).split('\n').length;
                    defs.set(name, { kind: 'class', line });
                }
            }
            return defs;
        }

        const baseDefs = collectTopDefs(baseStripped);
        const curDefs = collectTopDefs(curStripped);
        const curVarDecls = new Set();
        const varRe = /\b(?:var|let|const)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
        let vmMatch;
        while ((vmMatch = varRe.exec(curStripped)) !== null) curVarDecls.add(vmMatch[1]);

        function isIdentifierUsedInJs(strippedText, name) {
            const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
            let um;
            while ((um = re.exec(strippedText)) !== null) {
                const idx = um.index;
                let prev = idx - 1;
                while (prev >= 0 && /\s/.test(strippedText[prev])) prev--;
                if (prev >= 0 && strippedText[prev] === '.') continue;
                let next = idx + name.length;
                while (next < strippedText.length && /\s/.test(strippedText[next])) next++;
                if (next < strippedText.length && strippedText[next] === ':') {
                    const pChar = prev >= 0 ? strippedText[prev] : '';
                    if (pChar === '{' || pChar === ',') continue;
                }
                return true;
            }
            return false;
        }

        const anchorCandidates = [];
        if (diffInfo) {
            diffInfo.deletedAnchors.forEach(l => anchorCandidates.push(l));
            diffInfo.changed.forEach(l => anchorCandidates.push(l));
        }

        function pickBestLine(origLine) {
            if (anchorCandidates.length > 0) {
                let best = anchorCandidates[0];
                let bestDist = Math.abs(best - origLine);
                for (let i = 1; i < anchorCandidates.length; i++) {
                    const d = Math.abs(anchorCandidates[i] - origLine);
                    if (d < bestDist) {
                        best = anchorCandidates[i];
                        bestDist = d;
                    }
                }
                return Math.min(lines.length, Math.max(1, best));
            }
            return Math.min(lines.length, Math.max(1, origLine));
        }

        for (const [name, info] of baseDefs.entries()) {
            if (curDefs.has(name) || curVarDecls.has(name)) continue;

            let usedInSelf = isIdentifierUsedInJs(curStripped, name);
            let usedInOtherFile = null;

            if (!usedInSelf && options.allFiles && typeof options.allFiles === 'object') {
                for (const otherName of Object.keys(options.allFiles)) {
                    if (otherName === filename || otherName.startsWith('editor/')) continue;
                    const entry = options.allFiles[otherName];
                    if (!entry || entry.editable === false) continue;
                    const otherContent = typeof entry === 'string' ? entry : (entry.content || '');
                    if (!otherContent) continue;

                    if (otherName.endsWith('.js')) {
                        const otherStripped = stripJsCommentsAndLiterals(otherContent);
                        if (isIdentifierUsedInJs(otherStripped, name)) {
                            usedInOtherFile = otherName;
                            break;
                        }
                    } else if (otherName.endsWith('.html')) {
                        const fnCallRe = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`);
                        if (fnCallRe.test(otherContent)) {
                            usedInOtherFile = otherName;
                            break;
                        }
                    }
                }
            }

            if (usedInSelf || usedInOtherFile) {
                const targetLine = pickBestLine(info.line);
                const label = info.kind === 'class' ? `クラス「${name}」` : `関数「${name}()」`;
                const msg = usedInOtherFile
                    ? `[変更監視] 元のコードにあった${label}が削除されています（${usedInOtherFile} から参照されています）`
                    : `[変更監視] 元のコードにあった${label}が削除されたため、呼び出し箇所が成立しません`;
                const hint = `削除された${label}を元に戻すか、参照箇所を修正してください`;
                issues.push(createIssue(
                    targetLine,
                    1,
                    msg,
                    hint,
                    'error',
                    lines[targetLine - 1] || '',
                    true
                ));
            }
        }

        return issues;
    }

    /**
     * メイン診断関数
     * @param {string} filename ファイル名 (config.js, style.css, etc.) ※1引数呼び出し時は code として扱う後方互換あり
     * @param {string} code コード文字列
     * @param {Object} options オプション { baselineCode, changedLines, onsetLines, recentLines, allFiles }
     * @returns {Array} 発見された問題の配列
     */
    function lint(filename, code, options) {
        if (code === undefined && typeof filename === 'string') {
            code = filename;
            filename = 'config.js';
        }
        if (typeof code !== 'string') return [];
        filename = filename || 'config.js';

        if (!/\.(?:js|css|html|json)$/i.test(filename)) {
            return [];
        }

        const codeWithoutComments = filename.endsWith('.html')
            ? code.replace(/<!--[\s\S]*?-->/g, '').trim()
            : filename.endsWith('.css')
                ? code.replace(/\/\*[\s\S]*?\*\//g, '').trim()
                : code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').trim();

        if (!code.trim() || !codeWithoutComments) {
            return [createIssue(
                1,
                1,
                `ファイル「${filename}」の中身が空（またはコメントのみ）になっています`,
                `コードが消えてしまっています。「元に戻す（Undo）」または「初期設定に戻す（リセット）」で復元してください`,
                'error',
                (code.split('\n')[0] || '')
            )];
        }

        options = options || {};
        const diffInfo = options.baselineCode ? computeDiffInfo(options.baselineCode, code) : null;
        let changedLines = options.changedLines;
        if (!changedLines && diffInfo) {
            changedLines = diffInfo.activeAnchors || diffInfo.changed;
        }
        const onsetLines = options.onsetLines instanceof Set ? options.onsetLines : null;
        const recentLines = options.recentLines instanceof Set ? options.recentLines : null;

        const effectiveChangedLines = new Set();
        if (changedLines) changedLines.forEach(l => effectiveChangedLines.add(l));
        if (diffInfo && diffInfo.deletedAnchors) diffInfo.deletedAnchors.forEach(l => effectiveChangedLines.add(l));
        if (onsetLines) onsetLines.forEach(l => effectiveChangedLines.add(l));
        if (recentLines) recentLines.forEach(l => effectiveChangedLines.add(l));

        let issues = [];

        // 1. 全角文字チェック
        issues = issues.concat(checkFullwidthCharacters(filename, code));

        // 2. クォート閉じ忘れチェック
        issues = issues.concat(checkUnclosedQuotes(filename, code));

        // 3. 括弧対応チェック（エラー発生前後の差分ハンクによる原因特定付き）
        issues = issues.concat(checkBracketPairs(filename, code, diffInfo));

        // 4. ファイルタイプ別チェック
        if (filename.endsWith('config.js')) {
            issues = issues.concat(checkConfigSchemaAndTraps(code, effectiveChangedLines));
            if (issues.filter(i => i.severity === 'error').length === 0) {
                issues = issues.concat(checkJavaScriptNativeSyntax(code, effectiveChangedLines, true));
            }
        } else if (filename.endsWith('.js')) {
            if (issues.filter(i => i.severity === 'error').length === 0) {
                issues = issues.concat(checkJavaScriptNativeSyntax(code, effectiveChangedLines, false));
            }
            if (issues.filter(i => i.severity === 'error').length === 0) {
                issues = issues.concat(checkJavaScriptSemanticAndConfigRefs(filename, code, options));
                if (options.baselineCode) {
                    issues = issues.concat(checkBaselineIntegrity(filename, code, options, diffInfo));
                }
            }
        } else if (filename.endsWith('.css')) {
            issues = issues.concat(checkCSS(code, 0));
        } else if (filename.endsWith('.html')) {
            issues = issues.concat(checkHTML(code, effectiveChangedLines, diffInfo));
        } else if (filename.endsWith('.json')) {
            issues = issues.concat(checkJSON(code));
        }

        // 5. ファイル横断（クロスファイル）整合性チェック（未閉じコメントや未閉じタグによる後半飲み込み時は二次偽エラーを抑制）
        const hasSevereHtmlSwallow = filename.endsWith('.html') && issues.some(iss =>
            iss.message.includes('HTMLコメント「 <!-- 」が閉じられていません') ||
            iss.message.includes('に対応する閉じ「 > 」がありません') ||
            iss.message.includes('属性を囲む')
        );
        if (options.allFiles && !hasSevereHtmlSwallow) {
            issues = issues.concat(checkCrossFileIssues(filename, code, options.allFiles));
        }

        // 6. TODO警告（config.js の穴埋め箇所のみ対象）
        if (filename.endsWith('config.js')) {
            const warnings = checkTodoWarnings(code);
            issues = issues.concat(warnings);
        }

        // エラー発生前後の動きに基づく原因マーク付け（onsetLines > recentLines > diffInfo）
        for (const issue of issues) {
            const ln = issue.line;
            const isNearSet = (s) => s && (s.has(ln) || s.has(ln - 1) || s.has(ln + 1));
            if (onsetLines && (onsetLines.has(ln) || isNearSet(onsetLines))) {
                issue.isChangedByUser = true;
                issue.isOnsetCause = onsetLines.has(ln) ? 2 : 1;
            } else if (recentLines && (recentLines.has(ln) || isNearSet(recentLines))) {
                issue.isChangedByUser = true;
                issue.isOnsetCause = 1;
            } else if (effectiveChangedLines.has(ln) ||
                (diffInfo && diffInfo.activeAnchors && diffInfo.activeAnchors.has(ln))) {
                issue.isChangedByUser = true;
            }
        }

        // 重複除外
        const seen = new Set();
        const unique = [];

        for (const item of issues) {
            item.filename = item.filename || filename;
            const key = `${item.line}:${item.col}:${item.message}`;
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(item);
            }
        }

        // ソート順：
        // 1. エラー (severity === 'error') を警告より優先
        // 2. エラー発生トリガーとなった直前の動きの行 (isOnsetCause) を最優先
        // 3. ユーザーが変更・削除した行 (isChangedByUser) を優先
        // 4. 行番号順
        unique.sort((a, b) => {
            if (a.severity === 'error' && b.severity !== 'error') return -1;
            if (a.severity !== 'error' && b.severity === 'error') return 1;

            const aOnset = a.isOnsetCause || 0;
            const bOnset = b.isOnsetCause || 0;
            if (aOnset !== bOnset) return bOnset - aOnset;

            if (a.isChangedByUser && !b.isChangedByUser) return -1;
            if (!a.isChangedByUser && b.isChangedByUser) return 1;

            if (a.line !== b.line) return a.line - b.line;
            return a.col - b.col;
        });

        return unique;
    }

    /**
     * プロジェクト全体の横断一括診断関数（セーブ前・編集時の全ファイル検証用）
     * @param {Object} filesMap IDEの files オブジェクトまたは { path: content } マップ
     * @returns {Object} { byFile: { [path]: issues[] }, allIssues: issues[], totalErrors: number, totalWarnings: number }
     */
    function lintProject(filesMap) {
        const byFile = {};
        const allIssues = [];
        let totalErrors = 0;
        let totalWarnings = 0;

        if (!filesMap || typeof filesMap !== 'object') {
            return { byFile, allIssues, totalErrors, totalWarnings };
        }

        for (const key of Object.keys(filesMap)) {
            const entry = filesMap[key];
            if (entry === null || entry === undefined) continue;
            if (typeof entry === 'object' && (entry.isBinary || entry.type === 'xml' || entry.type === 'text')) {
                byFile[key] = [];
                continue;
            }
            const content = typeof entry === 'string' ? entry : (entry.content || '');
            const baseline = typeof entry === 'object' ? (entry.baselineContent || '') : '';
            const changedLines = baseline ? computeChangedLines(baseline, content) : new Set();

            const fileIssues = lint(key, content, {
                baselineCode: baseline,
                changedLines: changedLines,
                allFiles: filesMap
            });

            fileIssues.forEach(iss => {
                iss.filename = key;
                if (iss.severity === 'error') totalErrors++;
                else totalWarnings++;
                allIssues.push(iss);
            });
            byFile[key] = fileIssues;
        }

        return {
            byFile: byFile,
            allIssues: allIssues,
            totalErrors: totalErrors,
            totalWarnings: totalWarnings
        };
    }

    const Linter = {
        lint: lint,
        lintProject: lintProject,
        createIssue: createIssue,
        computeChangedLines: computeChangedLines,
        computeDiffInfo: computeDiffInfo
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = Linter;
        // CLI から直接実行された場合の簡易テストランナー (npm test 対応)
        if (typeof require !== 'undefined' && require.main === module) {
            const fs = require('fs');
            const path = require('path');
            const baseDir = path.resolve(__dirname, '..');
            const checkFiles = [
                'index.html',
                'config.js',
                'core.js',
                'style.css',
                'package.json',
                'assets/space-bg.jpg',
                'assets/space-nebula.jpg',
                'assets/octopus.png',
                'assets/squid.png',
                'assets/crab.png',
                'assets/player.png',
                'assets/ufo.png',
                'editor/index.html',
                'editor/ide.js',
                'editor/linter.js',
                'editor/ide.css',
                'editor/sticky-scroll.css',
                'editor/sticky-scroll.js'
            ];
            const filesMap = {};
            for (const f of checkFiles) {
                const fullPath = path.join(baseDir, f);
                if (fs.existsSync(fullPath)) {
                    filesMap[f] = { content: fs.readFileSync(fullPath, 'utf8') };
                }
            }
            const res = lintProject(filesMap);
            if (res.totalErrors > 0) {
                console.error(`❌ エラーが ${res.totalErrors} 件検出されました:`);
                res.allIssues.filter(iss => iss.severity === 'error').forEach(iss => {
                    console.error(`  - [${iss.filename}:${iss.line}] ${iss.message}`);
                });
                process.exit(1);
            } else {
                console.log(`✔ 全ファイルの構文・横断チェック完了 (エラー: 0件, 警告: ${res.totalWarnings}件)`);
            }
        }
    } else {
        global.Linter = Linter;
    }

})(typeof window !== 'undefined' ? window : global);
