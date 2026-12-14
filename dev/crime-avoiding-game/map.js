/**
 * マップ管理モジュール (map.js)
 *
 * - 3x3 / 4x4 / 5x5 の道路グラフ管理
 * - 通行止めエッジの判定
 * - SVG / DOM によるマップ描画、交差点ノードのハイライト
 * - 最短経路計算 (BFS)
 */

class MapManager {
    constructor() {
        this.currentMapType = '3x3';
        this.currentMapTheme = 'residential';
        this.currentGoalNodeId = null;
        this.nodes = {};
        this.edges = [];
        this.blockedEdges = new Set();
        this.container = null;
        this.onNodeClickCallback = null;

        this.initMapData('3x3', 'residential');
    }

    initMapData(mapType = '3x3', mapTheme = 'residential') {
        this.currentMapType = (mapType === '5x5' || mapType === '4x4') ? mapType : '3x3';
        this.currentMapTheme = (mapTheme === 'night_town' || mapTheme === 'night') ? 'night_town' : 'residential';
        this.currentGoalNodeId = null;
        this.nodes = {};
        this.edges = [];
        this.blockedEdges = new Set();

        if (this.currentMapType === '5x5') {
            this.build5x5Map();
        } else if (this.currentMapType === '4x4') {
            this.build4x4Map();
        } else {
            this.build3x3Map();
        }
    }

    buildGridNodeName(c, r, size) {
        const last = size - 1;
        if (c === last && r === last) return '南東角';
        if (c === 0 && r === 0) return '北西角';
        if (c === last && r === 0) return '北東角';
        if (c === 0 && r === last) return '南西角';
        if (r === 0) return `北通り ${c + 1}番`;
        if (r === last) return `南通り ${c + 1}番`;
        if (c === 0) return `西通り ${r + 1}番`;
        if (c === last) return `東通り ${r + 1}番`;
        return `中央 ${c + 1}-${r + 1}`;
    }

    // 3x3街区 (4x4交差点 = 16ノード)
    build3x3Map() {
        const xCoords = [4.8, 33.4, 65.2, 95.2];
        const yCoords = [4.8, 33.4, 65.2, 95.2];

        const residentialNames = {
            '0_0': '北西・邸宅角',
            '1_0': '北通り・コンビニ北西',
            '2_0': '北通り・公園北西',
            '3_0': '北東・公園角',
            '0_1': '西通り・川の木橋前',
            '1_1': '中央北・コンビニ南',
            '2_1': '中央北・公園南西',
            '3_1': '東通り・家庭菜園北',
            '0_2': '西通り・学校北西',
            '1_2': '中央南・赤い家南',
            '2_2': '中央南・広場北東',
            '3_2': '東通り・家庭菜園南',
            '0_3': '南西・学校角',
            '1_3': '南通り・学校南東',
            '2_3': '南通り・芝生広場南',
            '3_3': '南東・黒屋根角'
        };

        const useResidentialLandmarks = this.currentMapTheme === 'residential';

        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
                const id = `node_${c}_${r}`;
                const defaultName = useResidentialLandmarks
                    ? residentialNames[`${c}_${r}`]
                    : this.buildGridNodeName(c, r, 4);
                this.nodes[id] = {
                    id,
                    col: c,
                    row: r,
                    x: xCoords[c],
                    y: yCoords[r],
                    name: defaultName,
                    neighbors: []
                };
            }
        }

        // 通行止めエッジ
        this.addBlockedEdge('node_1_0', 'node_2_0');
        this.addBlockedEdge('node_1_2', 'node_2_2');

        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
                const id = `node_${c}_${r}`;
                if (c < 3) this.addEdge(id, `node_${c + 1}_${r}`);
                if (r < 3) this.addEdge(id, `node_${c}_${r + 1}`);
            }
        }
    }

    // 4x4街区 (5x5交差点 = 25ノード)
    build4x4Map() {
        const xCoords = [3.8, 26.5, 49.5, 72.8, 96.2];
        const yCoords = [3.8, 26.5, 49.5, 72.8, 96.2];

        for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 5; c++) {
                const id = `node_${c}_${r}`;
                this.nodes[id] = {
                    id,
                    col: c,
                    row: r,
                    x: xCoords[c],
                    y: yCoords[r],
                    name: this.buildGridNodeName(c, r, 5),
                    neighbors: []
                };
            }
        }

        this.addBlockedEdge('node_2_1', 'node_2_2');
        this.addBlockedEdge('node_3_2', 'node_3_3');

        for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 5; c++) {
                const id = `node_${c}_${r}`;
                if (c < 4) this.addEdge(id, `node_${c + 1}_${r}`);
                if (r < 4) this.addEdge(id, `node_${c}_${r + 1}`);
            }
        }
    }

    // 5x5街区 (6x6交差点 = 36ノード)
    build5x5Map() {
        const xCoords = [3.2, 21.9, 40.6, 59.4, 78.1, 96.8];
        const yCoords = [3.2, 21.9, 40.6, 59.4, 78.1, 96.8];

        for (let r = 0; r < 6; r++) {
            for (let c = 0; c < 6; c++) {
                const id = `node_${c}_${r}`;
                this.nodes[id] = {
                    id,
                    col: c,
                    row: r,
                    x: xCoords[c],
                    y: yCoords[r],
                    name: this.buildGridNodeName(c, r, 6),
                    neighbors: []
                };
            }
        }

        this.addBlockedEdge('node_2_2', 'node_3_2');
        this.addBlockedEdge('node_4_3', 'node_4_4');
        this.addBlockedEdge('node_1_4', 'node_2_4');

        for (let r = 0; r < 6; r++) {
            for (let c = 0; c < 6; c++) {
                const id = `node_${c}_${r}`;
                if (c < 5) this.addEdge(id, `node_${c + 1}_${r}`);
                if (r < 5) this.addEdge(id, `node_${c}_${r + 1}`);
            }
        }
    }

    getMapImagePath(mapType, mapTheme) {
        const isNight = mapTheme === 'night_town' || mapTheme === 'night';
        if (isNight) {
            if (mapType === '5x5') return 'pic/5×5(night_town).png';
            if (mapType === '4x4') return 'pic/4×4(night_town).png';
            return 'pic/3×3(night_town).png';
        }
        if (mapType === '5x5') return 'pic/5×5(residential area).png';
        if (mapType === '4x4') return 'pic/map_4x4(residential area).jpg';
        return 'pic/map_3x3(residential area).jpg';
    }

    getNodeDisplayName(nodeId, goalNodeId = null) {
        const node = this.nodes[nodeId];
        const fallback = node ? node.name : nodeId;
        const activeGoal = goalNodeId || this.currentGoalNodeId;
        if (window.languageManager) {
            return window.languageManager.getNodeName(nodeId, fallback, this.currentMapType, this.currentMapTheme, activeGoal);
        }
        return activeGoal && nodeId === activeGoal ? `${fallback}（避難所）` : fallback;
    }

    getEdgeKey(u, v) {
        return u < v ? `${u}--${v}` : `${v}--${u}`;
    }

    addBlockedEdge(u, v) {
        this.blockedEdges.add(this.getEdgeKey(u, v));
    }

    addEdge(u, v) {
        const key = this.getEdgeKey(u, v);
        const isBlocked = this.blockedEdges.has(key);

        this.edges.push({ u, v, isBlocked });

        if (!isBlocked) {
            this.nodes[u].neighbors.push(v);
            this.nodes[v].neighbors.push(u);
        }
    }

    getValidMoves(nodeId) {
        if (!this.nodes[nodeId]) return [];
        return this.nodes[nodeId].neighbors;
    }

    getShortestPath(startNodeId, targetNodeId) {
        if (!this.nodes[startNodeId] || !this.nodes[targetNodeId]) return null;
        if (startNodeId === targetNodeId) return [startNodeId];
        const queue = [[startNodeId]];
        const visited = new Set([startNodeId]);

        while (queue.length > 0) {
            const path = queue.shift();
            const curr = path[path.length - 1];

            if (curr === targetNodeId) {
                return path;
            }

            for (const neighbor of this.getValidMoves(curr)) {
                if (!visited.has(neighbor)) {
                    visited.add(neighbor);
                    queue.push([...path, neighbor]);
                }
            }
        }
        return null;
    }

    getDistance(u, v) {
        const path = this.getShortestPath(u, v);
        return path ? path.length - 1 : Infinity;
    }

    // 言語切り替え時にツールチップや通行止め標識を更新
    refreshTexts() {
        if (!this.container) return;
        const isKids = window.languageManager && window.languageManager.isKidsMode;

        this.container.querySelectorAll('.blocked-road-sign').forEach(sign => {
            sign.innerHTML = isKids ? '<span>とおれない</span>' : '<span>通行止</span>';
            sign.title = isKids ? 'こうじちゅう・はいれないよ' : '工事中・進入禁止';
        });

        for (const id in this.nodes) {
            const el = document.getElementById(`ui_${id}`);
            if (!el) continue;
            const label = this.getNodeDisplayName(id);
            el.title = label;
            const tip = el.querySelector('.node-tooltip');
            if (tip) tip.textContent = label;
        }
    }

    // ==========================================
    // UI レンダリング
    // ==========================================

    render(containerElement, onNodeClick) {
        this.container = containerElement;
        this.onNodeClickCallback = onNodeClick;

        this.container.innerHTML = '';

        const img = document.createElement('img');
        img.className = 'map-background-img';
        img.src = this.getMapImagePath(this.currentMapType, this.currentMapTheme);
        img.alt = '街の地図';
        this.container.appendChild(img);

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'map-svg-overlay');
        svg.setAttribute('viewBox', '0 0 100 100');

        for (const edge of this.edges) {
            if (edge.isBlocked) {
                const u = this.nodes[edge.u];
                const v = this.nodes[edge.v];
                const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                line.setAttribute('x1', u.x);
                line.setAttribute('y1', u.y);
                line.setAttribute('x2', v.x);
                line.setAttribute('y2', v.y);
                line.setAttribute('class', 'road-blocked-line');
                svg.appendChild(line);
            }
        }
        this.container.appendChild(svg);

        const blockedSignLayer = document.createElement('div');
        blockedSignLayer.className = 'map-blocked-signs-layer';
        const isKids = window.languageManager && window.languageManager.isKidsMode;
        for (const edge of this.edges) {
            if (edge.isBlocked) {
                const u = this.nodes[edge.u];
                const v = this.nodes[edge.v];
                const midX = (u.x + v.x) / 2;
                const midY = (u.y + v.y) / 2;

                const sign = document.createElement('div');
                sign.className = 'blocked-road-sign';
                sign.style.left = `${midX}%`;
                sign.style.top = `${midY}%`;
                sign.innerHTML = isKids ? '<span>とおれない</span>' : '<span>通行止</span>';
                sign.title = isKids ? 'こうじちゅう・はいれないよ' : '工事中・進入禁止';
                blockedSignLayer.appendChild(sign);
            }
        }
        this.container.appendChild(blockedSignLayer);

        const nodesLayer = document.createElement('div');
        nodesLayer.className = 'map-nodes-layer';

        for (const id in this.nodes) {
            const node = this.nodes[id];
            const nodeDisplayName = this.getNodeDisplayName(node.id);
            const el = document.createElement('div');
            const nodeEdgeClasses = [];
            if (node.x <= 12) nodeEdgeClasses.push('edge-left');
            else if (node.x >= 88) nodeEdgeClasses.push('edge-right');
            el.className = `map-node-point ${nodeEdgeClasses.join(' ')}`.trim();
            el.id = `ui_${node.id}`;
            el.setAttribute('data-id', node.id);
            el.style.left = `${node.x}%`;
            el.style.top = `${node.y}%`;
            el.title = nodeDisplayName;

            const tip = document.createElement('span');
            tip.className = 'node-tooltip';
            tip.textContent = nodeDisplayName;
            el.appendChild(tip);

            el.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.onNodeClickCallback) {
                    this.onNodeClickCallback(node.id);
                }
            });

            nodesLayer.appendChild(el);
        }
        this.container.appendChild(nodesLayer);

        const entityLayer = document.createElement('div');
        entityLayer.className = 'map-entity-layer';
        entityLayer.id = 'mapEntityLayer';
        this.container.appendChild(entityLayer);
    }

    updateDisplay({
        myNodeId,
        myRole,
        selectedNextNodeId = null,
        opponentNodeId,
        goalNodeId,
        validMoveNodeIds = [],
        myTrail = [],
        opponentTrail = [],
        isInitialPeek = false
    }) {
        if (!this.container) return;

        if (goalNodeId && this.currentGoalNodeId !== goalNodeId) {
            this.currentGoalNodeId = goalNodeId;
            this.refreshTexts();
        }

        for (const id in this.nodes) {
            const el = document.getElementById(`ui_${id}`);
            if (!el) continue;

            el.classList.remove('is-current', 'is-valid-move', 'is-goal', 'is-opponent', 'is-selected-next');

            if (validMoveNodeIds.includes(id)) {
                el.classList.add('is-valid-move');
            }
            if (id === goalNodeId) {
                el.classList.add('is-goal');
            }
            if (id === myNodeId) {
                el.classList.add('is-current');
            }
            if (id === selectedNextNodeId) {
                el.classList.add('is-selected-next');
            }
            if (id === opponentNodeId) {
                el.classList.add('is-opponent');
            }
        }

        const entityLayer = document.getElementById('mapEntityLayer');
        if (!entityLayer) return;
        entityLayer.innerHTML = '';

        const isKids = window.languageManager && window.languageManager.isKidsMode;
        const getEdgeClasses = (node) => {
            const cls = [];
            if (node.x <= 12) cls.push('edge-left');
            else if (node.x >= 88) cls.push('edge-right');
            if (node.y >= 88) cls.push('edge-bottom');
            return cls.join(' ');
        };

        // ゴールピン
        if (goalNodeId && this.nodes[goalNodeId]) {
            const goalNode = this.nodes[goalNodeId];
            const goalPin = document.createElement('div');
            goalPin.className = `entity-goal-flag ${getEdgeClasses(goalNode)}`.trim();
            goalPin.style.left = `${goalNode.x}%`;
            goalPin.style.top = `${goalNode.y}%`;
            const goalLabel = isKids ? 'ゴール (あんぜん)' : '目的地 (安全地帯)';
            goalPin.innerHTML = `
                <div class="goal-pulse"></div>
                <div class="goal-icon">🏁</div>
                <div class="goal-label">${goalLabel}</div>
            `;
            entityLayer.appendChild(goalPin);
        }

        // 次の移動先ターゲットピン
        if (selectedNextNodeId && this.nodes[selectedNextNodeId]) {
            const targetNode = this.nodes[selectedNextNodeId];
            const targetPin = document.createElement('div');
            targetPin.className = `entity-target-pin ${getEdgeClasses(targetNode)}`.trim();
            targetPin.style.left = `${targetNode.x}%`;
            targetPin.style.top = `${targetNode.y}%`;
            const targetLabel = isKids ? 'いくばしょ（よてい）' : '移動先（予定）';
            targetPin.innerHTML = `
                <div class="target-pulse"></div>
                <div class="target-icon">📍</div>
                <div class="target-label">${targetLabel}</div>
            `;
            entityLayer.appendChild(targetPin);
        }

        // 自分の足跡トレイル
        if (myTrail && myTrail.length > 0) {
            myTrail.forEach((nodeId, idx) => {
                const node = this.nodes[nodeId];
                if (!node || nodeId === myNodeId) return;
                const dot = document.createElement('div');
                dot.className = `trail-dot trail-${myRole}`;
                dot.style.left = `${node.x}%`;
                dot.style.top = `${node.y}%`;
                dot.style.opacity = Math.max(0.15, 0.6 - (myTrail.length - idx) * 0.08);
                entityLayer.appendChild(dot);
            });
        }

        // 振り返り用: 相手の足跡トレイル
        if (opponentTrail && opponentTrail.length > 0) {
            const oppRole = myRole === 'criminal' ? 'victim' : 'criminal';
            opponentTrail.forEach((nodeId, idx) => {
                const node = this.nodes[nodeId];
                if (!node || nodeId === opponentNodeId) return;
                const dot = document.createElement('div');
                dot.className = `trail-dot trail-${oppRole}`;
                dot.style.left = `${node.x}%`;
                dot.style.top = `${node.y}%`;
                dot.style.opacity = Math.max(0.2, 0.7 - (opponentTrail.length - idx) * 0.08);
                entityLayer.appendChild(dot);
            });
        }

        // 相手のマーカー
        if (opponentNodeId && this.nodes[opponentNodeId]) {
            const oppNode = this.nodes[opponentNodeId];
            const oppEl = document.createElement('div');
            const oppRole = myRole === 'criminal' ? 'victim' : 'criminal';
            oppEl.className = `entity-player marker-${oppRole} ${isInitialPeek ? 'pulse-peek' : ''} ${getEdgeClasses(oppNode)}`.trim();
            oppEl.style.left = `${oppNode.x}%`;
            oppEl.style.top = `${oppNode.y}%`;

            const icon = oppRole === 'criminal' ? '🦹' : '🏃';
            let label = '';
            if (isKids) {
                label = isInitialPeek
                    ? 'あいての スタートばしょ！'
                    : (oppRole === 'criminal' ? 'おうひと (あいて)' : 'にげるひと (あいて)');
            } else {
                label = isInitialPeek ? '相手の初期位置！' : (oppRole === 'criminal' ? '犯罪者（相手）' : '被害者（相手）');
            }

            oppEl.innerHTML = `
                <div class="player-avatar-ring"></div>
                <div class="player-icon">${icon}</div>
                <div class="player-tag tag-${oppRole}">${label}</div>
            `;
            entityLayer.appendChild(oppEl);
        }

        // 自分のマーカー
        if (myNodeId && this.nodes[myNodeId]) {
            const myNode = this.nodes[myNodeId];
            const meEl = document.createElement('div');
            meEl.className = `entity-player marker-${myRole} is-self ${getEdgeClasses(myNode)}`.trim();
            meEl.style.left = `${myNode.x}%`;
            meEl.style.top = `${myNode.y}%`;

            const icon = myRole === 'criminal' ? '🦹' : '🏃';
            let label = '';
            if (isKids) {
                label = myRole === 'criminal' ? 'あなた (おうがわ)' : 'あなた (にげるがわ)';
            } else {
                label = myRole === 'criminal' ? 'あなた (犯罪者)' : 'あなた (被害者)';
            }

            meEl.innerHTML = `
                <div class="player-avatar-ring self-ring"></div>
                <div class="player-icon">${icon}</div>
                <div class="player-tag tag-self">${label}</div>
            `;
            entityLayer.appendChild(meEl);
        }
    }
}

// グローバルインスタンス
window.mapManager = new MapManager();
