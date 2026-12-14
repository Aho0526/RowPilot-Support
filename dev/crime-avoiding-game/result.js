/**
 * リザルト・振り返り画面モジュール (result.js)
 *
 * - 勝敗発表シート
 * - ゲーム画面マップ上での答え合わせリプレイ機能
 * - 同時ターン単位のタイムライン構築と双方の移動軌跡表示
 * - チャット発言時の本当の居場所ハイライトとクリックジャンプ
 * - 教育的ポイントの解説
 */

class ResultManager {
    constructor() {
        this.reviewData = null;
        this.timelineEvents = [];
        this.currentStepIndex = 0;
        this.isPlayingReplay = false;
        this.replayTimer = null;
        this.initialized = false;

        this.myRole = 'victim';
        this.myPlayerId = null;
        this.wasBlocked = false;
        this.highlightTimer = null;
        this.highlightedNodeEl = null;
    }

    init() {
        if (this.initialized) return;
        this.initialized = true;

        const btnStartMapReplay = document.getElementById('btnStartMapReplay');
        const btnStartMapReplayFooter = document.getElementById('btnStartMapReplayFooter');
        if (btnStartMapReplay) {
            btnStartMapReplay.addEventListener('click', () => this.openMapReplay());
        }
        if (btnStartMapReplayFooter) {
            btnStartMapReplayFooter.addEventListener('click', () => this.openMapReplay());
        }

        const btnPlayPause = document.getElementById('btnReplayPlayPause');
        if (btnPlayPause) {
            btnPlayPause.addEventListener('click', () => this.toggleReplay());
        }

        const btnPrev = document.getElementById('btnReplayPrev');
        if (btnPrev) {
            btnPrev.addEventListener('click', () => this.prevStep());
        }

        const btnNext = document.getElementById('btnReplayNext');
        if (btnNext) {
            btnNext.addEventListener('click', () => this.nextStep());
        }

        const slider = document.getElementById('replayMapSlider');
        if (slider) {
            slider.addEventListener('input', (e) => {
                this.pauseReplay();
                this.setTimelineStep(parseInt(e.target.value, 10));
            });
        }

        const btnReopen = document.getElementById('btnReopenResultModal');
        if (btnReopen) {
            btnReopen.addEventListener('click', () => this.closeMapReplay());
        }

        const btnHome = document.getElementById('btnReplayReturnHome');
        if (btnHome) {
            btnHome.addEventListener('click', () => {
                if (window.gameManager && window.gameManager.returnToTitle) {
                    window.gameManager.returnToTitle();
                } else {
                    window.location.reload();
                }
            });
        }

        window.addEventListener('kidsModeChanged', () => {
            if (!this.reviewData) return;
            const playBtn = document.getElementById('btnReplayPlayPause');
            if (playBtn && window.languageManager) {
                playBtn.textContent = this.isPlayingReplay
                    ? window.languageManager.t('btnReplayPause')
                    : window.languageManager.t('btnReplayPlay');
            }
            const resolvedWinner = this.reviewData.room?.winner === 'criminal' ? 'criminal' : 'victim';
            const isPerfectTracking = !!(this.reviewData.room?.is_perfect_tracking || this.reviewData.room?.isPerfectTracking);
            const showBlockEduHighlight = resolvedWinner === 'victim' && this.wasBlocked;
            this.updateEducationBanner(resolvedWinner, isPerfectTracking, showBlockEduHighlight);
            this.renderChatReview();
            this.renderEducationalTakeaways(resolvedWinner, this.myRole, showBlockEduHighlight, isPerfectTracking);
            const replayPanel = document.getElementById('replayControllerPanel');
            if (replayPanel && !replayPanel.classList.contains('hidden')) {
                this.setTimelineStep(this.currentStepIndex);
            }
        });
    }

    reset() {
        this.pauseReplay();
        this.clearSpeakingHighlight();
        this.reviewData = null;
        this.timelineEvents = [];
        this.currentStepIndex = 0;
        this.wasBlocked = false;
        if (window.chatManager && window.chatManager.setReplayMode) {
            window.chatManager.setReplayMode(false, null);
        }
    }

    escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    makeMessageKey(msg) {
        if (!msg) return '';
        return `${msg.id || ''}_${msg.timestamp || 0}_${msg.content || ''}`;
    }

    getDefaultNodes(mapType) {
        if (mapType === '5x5') {
            return { victim: 'node_0_5', criminal: 'node_5_0', goal: 'node_5_5' };
        }
        if (mapType === '4x4') {
            return { victim: 'node_0_4', criminal: 'node_4_0', goal: 'node_4_4' };
        }
        return { victim: 'node_0_3', criminal: 'node_3_0', goal: 'node_3_3' };
    }

    clearSpeakingHighlight() {
        if (this.highlightTimer) {
            clearTimeout(this.highlightTimer);
            this.highlightTimer = null;
        }
        if (this.highlightedNodeEl) {
            this.highlightedNodeEl.classList.remove('is-speaking-highlight');
            this.highlightedNodeEl = null;
        }
    }

    async showResult(roomId, winner, finishReason, myRole, myPlayerId = null, wasBlocked = false) {
        this.init();
        this.pauseReplay();
        this.clearSpeakingHighlight();

        this.myRole = myRole || 'victim';
        this.myPlayerId = myPlayerId;
        this.wasBlocked = !!wasBlocked;

        const modal = document.getElementById('resultModal');
        if (!modal) return;

        try {
            this.reviewData = await window.apiService.getReviewData(roomId);
            if (this.reviewData && Array.isArray(this.reviewData.players)) {
                if (this.reviewData.players.some(p => p.is_blocked === 1 || p.isBlocked === true)) {
                    this.wasBlocked = true;
                }
            }
            if (!winner && this.reviewData?.room?.winner) {
                winner = this.reviewData.room.winner;
            }
            if (!finishReason && this.reviewData?.room?.finish_reason) {
                finishReason = this.reviewData.room.finish_reason;
            }
        } catch (e) {
            console.error('振り返りデータ取得失敗:', e);
            this.reviewData = null;
        }

        const resolvedWinner = winner === 'criminal' ? 'criminal' : 'victim';
        const isWin = resolvedWinner === this.myRole;
        const isPerfectTracking = !!(this.reviewData?.room?.is_perfect_tracking || this.reviewData?.room?.isPerfectTracking);
        const showBlockEduHighlight = resolvedWinner === 'victim' && this.wasBlocked;

        // 勝敗確定後にサウンドを再生
        if (window.soundManager) {
            if (isWin) {
                window.soundManager.playVictorySound();
            } else {
                window.soundManager.playDefeatSound();
            }
        }

        const titleEl = document.getElementById('resultTitle');
        const reasonEl = document.getElementById('resultReason');
        const badgeEl = document.getElementById('resultWinnerBadge');

        const lm = window.languageManager;
        const isKids = !!(lm && lm.isKidsMode);

        titleEl.textContent = isWin
            ? (lm ? lm.t('resultWinTitle') : 'あなたの勝利！')
            : (lm ? lm.t('resultLoseTitle') : '敗北…');
        titleEl.className = isWin ? 'result-win' : 'result-lose';

        if (resolvedWinner === 'victim') {
            badgeEl.textContent = lm ? lm.t('resultBadgeVictimWin') : '逃走成功 (被害者の勝ち)';
        } else {
            badgeEl.textContent = lm ? lm.t('resultBadgeCriminalWin') : '捕獲完了 (犯罪者の勝ち)';
        }
        badgeEl.className = `winner-badge winner-${resolvedWinner}`;

        if (finishReason) {
            if (isKids) {
                if (finishReason.includes('目的地') || finishReason.includes('逃げ込み')) {
                    reasonEl.textContent = 'ゴールに とうちゃくして にげきりました！';
                } else if (finishReason.includes('すれ違い')) {
                    reasonEl.textContent = 'すれちがいで つかまってしまいました！';
                } else if (finishReason.includes('接触') || finishReason.includes('確保') || finishReason.includes('捕獲')) {
                    reasonEl.textContent = 'おなじ ばしょで つかまってしまいました！';
                } else if (finishReason.includes('逃げ切り') || finishReason.includes('時間切れ')) {
                    reasonEl.textContent = 'じかんぎれまで にげきりました！';
                } else if (finishReason.includes('降伏')) {
                    reasonEl.textContent = isWin ? 'あいてが こうさんしたため かち！' : 'こうさんしました。';
                } else if (finishReason.includes('通信切断')) {
                    reasonEl.textContent = 'あいての つうしんが きれたため ゲームしゅうりょう！';
                } else {
                    reasonEl.textContent = finishReason;
                }
            } else {
                reasonEl.textContent = finishReason;
            }
        } else {
            reasonEl.textContent = isKids ? 'ゲームが おわりました' : 'ゲームが終了しました';
        }

        this.updateEducationBanner(resolvedWinner, isPerfectTracking, showBlockEduHighlight);

        this.buildTimeline();
        modal.classList.remove('hidden');

        this.renderChatReview();
        this.renderEducationalTakeaways(resolvedWinner, this.myRole, showBlockEduHighlight, isPerfectTracking);
    }

    updateEducationBanner(resolvedWinner, isPerfectTracking, showBlockEduHighlight) {
        const eduBanner = document.getElementById('resultEducationBanner');
        if (!eduBanner) return;

        const lm = window.languageManager;
        const titleEl = eduBanner.querySelector('.edu-banner-title');
        const mainEl = eduBanner.querySelector('.edu-banner-main-text');
        const subEl = eduBanner.querySelector('.edu-banner-sub-text');

        const setBannerTexts = (titleKey, mainKey, subKey) => {
            if (titleEl && lm) titleEl.textContent = lm.t(titleKey);
            if (mainEl && lm) mainEl.textContent = lm.t(mainKey);
            if (subEl && lm) subEl.textContent = lm.t(subKey);
        };

        if (isPerfectTracking && resolvedWinner === 'criminal') {
            eduBanner.classList.remove('hidden');
            eduBanner.classList.add('is-tracking-reveal');
            setBannerTexts('eduRevealLossTitle', 'eduRevealLossMain', 'eduRevealLossSub');
        } else if (isPerfectTracking && resolvedWinner === 'victim' && this.wasBlocked) {
            eduBanner.classList.remove('hidden');
            eduBanner.classList.remove('is-tracking-reveal');
            setBannerTexts('eduRevealWinTitle', 'eduRevealWinMain', 'eduRevealWinSub');
        } else if (showBlockEduHighlight) {
            eduBanner.classList.remove('hidden');
            eduBanner.classList.remove('is-tracking-reveal');
            setBannerTexts('eduBannerTitle', 'eduBannerMain', 'eduBannerSub');
        } else {
            eduBanner.classList.add('hidden');
            eduBanner.classList.remove('is-tracking-reveal');
            setBannerTexts('eduBannerTitle', 'eduBannerMain', 'eduBannerSub');
        }
    }

    // 同時ターン単位でタイムラインを構築
    buildTimeline() {
        this.timelineEvents = [];
        if (!this.reviewData) return;

        const { moves, messages, room } = this.reviewData;
        const defaults = this.getDefaultNodes(room?.map_type || '3x3');

        // 移動レコードをターンごとに集約
        const movesByTurn = new Map();
        (moves || []).forEach(m => {
            const t = typeof m.turn === 'number' ? m.turn : Number(m.turn || 0);
            if (!movesByTurn.has(t)) {
                movesByTurn.set(t, {
                    turn: t,
                    victimFrom: null,
                    victimTo: null,
                    criminalFrom: null,
                    criminalTo: null,
                    timestamp: m.timestamp || 0,
                    elapsed: typeof m.elapsed_seconds === 'number' ? m.elapsed_seconds : 0,
                });
            }
            const grp = movesByTurn.get(t);
            if (m.role === 'victim') {
                if (!grp.victimFrom) grp.victimFrom = m.from_node || m.to_node;
                grp.victimTo = m.to_node;
            } else if (m.role === 'criminal') {
                if (!grp.criminalFrom) grp.criminalFrom = m.from_node || m.to_node;
                grp.criminalTo = m.to_node;
            }
            if (m.timestamp && (!grp.timestamp || m.timestamp < grp.timestamp)) {
                grp.timestamp = m.timestamp;
            }
            if (typeof m.elapsed_seconds === 'number') {
                grp.elapsed = m.elapsed_seconds;
            }
        });

        const allEvents = [];
        const sortedTurns = Array.from(movesByTurn.keys()).sort((a, b) => a - b);

        // 初期位置イベント（turn 0 が無ければ最初のターン移動の from_node から補完）
        if (movesByTurn.has(0)) {
            const initGrp = movesByTurn.get(0);
            allEvents.push({
                type: 'init',
                sortOrder: 0,
                turn: 0,
                victim_node: initGrp.victimTo || defaults.victim,
                criminal_node: initGrp.criminalTo || defaults.criminal,
                timestamp: initGrp.timestamp || room?.started_at || 0,
                elapsed: 0,
                isSwap: false,
            });
        } else if (sortedTurns.length > 0) {
            const firstGrp = movesByTurn.get(sortedTurns[0]);
            allEvents.push({
                type: 'init',
                sortOrder: 0,
                turn: 0,
                victim_node: firstGrp.victimFrom || defaults.victim,
                criminal_node: firstGrp.criminalFrom || defaults.criminal,
                timestamp: room?.started_at || Math.max(0, (firstGrp.timestamp || 1) - 1),
                elapsed: 0,
                isSwap: false,
            });
        }

        // 各ターンの同時移動イベント
        for (const t of sortedTurns) {
            if (t === 0) continue;
            const grp = movesByTurn.get(t);
            const isSwap = !!(
                grp.victimFrom &&
                grp.criminalFrom &&
                grp.victimTo &&
                grp.criminalTo &&
                grp.victimFrom !== grp.victimTo &&
                grp.victimFrom === grp.criminalTo &&
                grp.victimTo === grp.criminalFrom
            );
            allEvents.push({
                type: 'turn_move',
                sortOrder: 1,
                turn: t,
                victim_from: grp.victimFrom,
                victim_node: grp.victimTo,
                criminal_from: grp.criminalFrom,
                criminal_node: grp.criminalTo,
                timestamp: grp.timestamp,
                elapsed: grp.elapsed,
                isSwap,
            });
        }

        // チャットイベント
        const IGNORED_PHRASES = ['どこへ逃げるべきか', 'どこへ にげようかな', 'どこに潜んでいるんだ', 'どこに いるのかな'];
        (messages || []).forEach(msg => {
            const c = msg.content || '';
            if (IGNORED_PHRASES.some(phrase => c.includes(phrase))) return;
            allEvents.push({
                type: 'chat',
                sortOrder: 2,
                role: msg.role,
                turn: msg.turn || 1,
                content: msg.content,
                sender: msg.sender_name,
                senderNode: msg.sender_node_at_time,
                timestamp: msg.timestamp || 0,
                elapsed: typeof msg.elapsed_seconds === 'number' ? msg.elapsed_seconds : 0,
                rawMessage: msg,
                msgKey: this.makeMessageKey(msg),
            });
        });

        // 初期配置を先頭にし、以降は timestamp 昇順、同時刻は移動をチャットより前に配置
        allEvents.sort((a, b) => {
            if (a.type === 'init' && b.type !== 'init') return -1;
            if (b.type === 'init' && a.type !== 'init') return 1;
            if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
            if (a.elapsed !== b.elapsed) return a.elapsed - b.elapsed;
            return a.sortOrder - b.sortOrder;
        });

        this.timelineEvents = allEvents;

        const slider = document.getElementById('replayMapSlider');
        if (slider) {
            slider.min = 0;
            slider.max = Math.max(0, this.timelineEvents.length - 1);
            slider.value = 0;
        }
    }

    jumpToMessage(msg) {
        const targetKey = this.makeMessageKey(msg);
        let stepIdx = this.timelineEvents.findIndex(ev => ev.type === 'chat' && ev.msgKey === targetKey);
        if (stepIdx === -1) {
            stepIdx = this.timelineEvents.findIndex(ev =>
                ev.type === 'chat' && ev.timestamp === msg.timestamp && ev.content === msg.content
            );
        }
        if (stepIdx !== -1) {
            this.pauseReplay();
            this.setTimelineStep(stepIdx);
        }
    }

    openMapReplay(autoPlay = true) {
        this.pauseReplay();

        const modal = document.getElementById('resultModal');
        if (modal) modal.classList.add('hidden');

        // 該当ルームのマップサイズ・テーマと一致していない場合は再初期化
        const roomMapType = this.reviewData?.room?.map_type;
        const roomMapTheme = this.reviewData?.room?.map_theme || 'residential';
        if (roomMapType && (window.mapManager.currentMapType !== roomMapType || window.mapManager.currentMapTheme !== roomMapTheme)) {
            window.mapManager.initMapData(roomMapType, roomMapTheme);
            const mapContainer = document.getElementById('gameMapContainer');
            if (mapContainer) {
                window.mapManager.render(mapContainer, null);
            }
        }

        const turnPanel = document.getElementById('turnActionPanel');
        if (turnPanel) turnPanel.classList.add('hidden');

        const replayPanel = document.getElementById('replayControllerPanel');
        if (replayPanel) replayPanel.classList.remove('hidden');

        if (window.chatManager) {
            if (this.reviewData?.room?.started_at && window.chatManager.setSessionStartTime) {
                window.chatManager.setSessionStartTime(this.reviewData.room.started_at);
            }
            const players = this.reviewData?.players || [];
            const opp = (this.myPlayerId && players.find(p => p.id !== this.myPlayerId))
                || players.find(p => p.role !== this.myRole);
            if (opp && window.chatManager.setOpponentProfile) {
                const isAi = !!this.reviewData?.room?.is_ai_mode || !!this.reviewData?.room?.isAiMode;
                const handle = isAi ? '@ai_opponent' : `@room_${String(this.reviewData?.room?.id || '').toLowerCase()}`;
                window.chatManager.setOpponentProfile(opp.name, handle, 'pic/joho-ranger.png');
            }
            if (window.chatManager.setReplayMode) {
                window.chatManager.setReplayMode(true, (msg) => this.jumpToMessage(msg));
            }
        }

        this.setTimelineStep(0);
        if (autoPlay && this.timelineEvents.length > 1) {
            this.startReplay();
        }
    }

    closeMapReplay() {
        this.pauseReplay();
        this.clearSpeakingHighlight();
        const modal = document.getElementById('resultModal');
        if (modal) modal.classList.remove('hidden');
    }

    setTimelineStep(stepIndex) {
        if (!this.timelineEvents || this.timelineEvents.length === 0) return;

        this.currentStepIndex = Math.max(0, Math.min(stepIndex, this.timelineEvents.length - 1));
        const slider = document.getElementById('replayMapSlider');
        if (slider) slider.value = this.currentStepIndex;

        const mapType = this.reviewData?.room?.map_type || '3x3';
        const defaults = this.getDefaultNodes(mapType);
        let victimNode = defaults.victim;
        let criminalNode = defaults.criminal;

        const initEv = this.timelineEvents.find(e => e.type === 'init');
        if (initEv) {
            if (initEv.victim_node) victimNode = initEv.victim_node;
            if (initEv.criminal_node) criminalNode = initEv.criminal_node;
        }

        const victimTrail = [];
        const criminalTrail = [];
        let currentTurn = 0;

        for (let i = 0; i <= this.currentStepIndex; i++) {
            const ev = this.timelineEvents[i];
            if (!ev) continue;
            if (typeof ev.turn === 'number') currentTurn = ev.turn;

            if (ev.type === 'init' || ev.type === 'turn_move') {
                if (ev.victim_node) {
                    victimNode = ev.victim_node;
                    if (victimTrail[victimTrail.length - 1] !== ev.victim_node) {
                        victimTrail.push(ev.victim_node);
                    }
                }
                if (ev.criminal_node) {
                    criminalNode = ev.criminal_node;
                    if (criminalTrail[criminalTrail.length - 1] !== ev.criminal_node) {
                        criminalTrail.push(ev.criminal_node);
                    }
                }
            }
        }

        // 閲覧している自分の役職視点でマーカーと軌跡を描画
        const isCriminalView = this.myRole === 'criminal';
        const myViewNode = isCriminalView ? criminalNode : victimNode;
        const goalNode = this.reviewData?.room?.victim_goal_node || defaults.goal;
        window.mapManager.updateDisplay({
            myNodeId: myViewNode,
            myRole: this.myRole,
            opponentNodeId: isCriminalView ? victimNode : criminalNode,
            goalNodeId: goalNode,
            myTrail: isCriminalView ? criminalTrail : victimTrail,
            opponentTrail: isCriminalView ? victimTrail : criminalTrail,
            isInitialPeek: false
        });

        const locNameEl = document.getElementById('currentLocationName');
        if (locNameEl && myViewNode) {
            locNameEl.textContent = window.mapManager.getNodeDisplayName(myViewNode, goalNode);
        }

        const dist = window.mapManager.getDistance(victimNode, criminalNode);
        const distEl = document.getElementById('replayDistanceDisplay');
        const stepEl = document.getElementById('replayStepDisplay');
        const timeEl = document.getElementById('replayTimestampDisplay');
        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);

        const currentEvent = this.timelineEvents[this.currentStepIndex];
        let elapsed = 0;
        if (currentEvent) {
            if (typeof currentEvent.elapsed === 'number' && !isNaN(currentEvent.elapsed)) {
                elapsed = currentEvent.elapsed;
            } else if (currentEvent.timestamp && this.reviewData?.room?.started_at) {
                elapsed = Math.max(0, Math.floor((currentEvent.timestamp - this.reviewData.room.started_at) / 1000));
            }
        }
        const minStr = Math.floor(elapsed / 60);
        const secStr = Math.floor(elapsed % 60).toString().padStart(2, '0');

        if (stepEl) {
            if (currentEvent && currentEvent.type === 'init') {
                stepEl.textContent = isKids ? 'スタート ばしょ' : '開始時 初期配置';
            } else {
                stepEl.textContent = isKids ? `だい ${currentTurn || 1} ターン` : `第 ${currentTurn || 1} ターン`;
            }
        }

        if (timeEl) {
            timeEl.textContent = `${minStr}:${secStr} 時点 (${this.currentStepIndex + 1}/${this.timelineEvents.length})`;
        }

        if (distEl) {
            if (currentEvent && currentEvent.isSwap) {
                distEl.textContent = isKids ? 'すれちがいで つかまった！' : 'すれ違い接触発生！';
                distEl.style.background = '#fee2e2';
                distEl.style.color = '#dc2626';
                distEl.style.borderColor = '#fca5a5';
            } else if (dist === 0) {
                distEl.textContent = isKids ? 'おなじ ばしょで せっしょく！' : '接触発生！同じ交差点';
                distEl.style.background = '#fee2e2';
                distEl.style.color = '#dc2626';
                distEl.style.borderColor = '#fca5a5';
            } else if (dist <= 1) {
                distEl.textContent = isKids ? 'すぐ となり！きょり 1くかく' : '最接近！隣接 1区画';
                distEl.style.background = '#fef3c7';
                distEl.style.color = '#b45309';
                distEl.style.borderColor = '#fde68a';
            } else {
                distEl.textContent = isKids ? `きょり: ${dist}くかく` : `距離: ${dist}区画`;
                distEl.style.background = '#f0fdf4';
                distEl.style.color = '#15803d';
                distEl.style.borderColor = '#86efac';
            }
        }

        // チャット発言ノードをハイライト
        this.clearSpeakingHighlight();
        if (currentEvent && currentEvent.type === 'chat' && currentEvent.role !== 'system') {
            const speakingNode = currentEvent.senderNode || (currentEvent.role === 'criminal' ? criminalNode : victimNode);
            const pinEl = document.getElementById(`ui_${speakingNode}`);
            if (pinEl) {
                pinEl.classList.add('is-speaking-highlight');
                this.highlightedNodeEl = pinEl;
                this.highlightTimer = setTimeout(() => {
                    this.clearSpeakingHighlight();
                }, 1400);
            }
        }

        // DM画面に全メッセージを表示しつつ現在ステップまでの到達状態・アクティブ発言を同期
        if (window.chatManager) {
            const players = this.reviewData?.players || [];
            const myPlayer = (this.myPlayerId && players.find(p => p.id === this.myPlayerId))
                || players.find(p => p.role === this.myRole)
                || players[0];
            const resolvedMyId = myPlayer ? myPlayer.id : (this.myPlayerId || 'me');

            const allReplayMessages = [];
            const reachedKeys = new Set();
            for (let i = 0; i < this.timelineEvents.length; i++) {
                const ev = this.timelineEvents[i];
                if (ev && ev.type === 'chat') {
                    const msgObj = ev.rawMessage || {
                        id: 'replay_msg_' + i,
                        player_id: ev.role === this.myRole ? resolvedMyId : 'opponent',
                        role: ev.role,
                        sender_name: ev.sender,
                        content: ev.content,
                        turn: ev.turn,
                        timestamp: ev.timestamp
                    };
                    allReplayMessages.push(msgObj);
                    if (i <= this.currentStepIndex) {
                        reachedKeys.add(this.makeMessageKey(msgObj));
                    }
                }
            }
            const activeKey = currentEvent && currentEvent.type === 'chat' ? currentEvent.msgKey : null;
            window.chatManager.updateMessages(allReplayMessages, resolvedMyId, this.myRole, true, activeKey, reachedKeys);
        }
    }

    // チャット振り返りリスト
    renderChatReview() {
        const listEl = document.getElementById('reviewChatList');
        if (!listEl || !this.reviewData) return;

        listEl.innerHTML = '';
        const rawMessages = this.reviewData.messages || [];
        const IGNORED_PHRASES = ['どこへ逃げるべきか', 'どこへ にげようかな', 'どこに潜んでいるんだ', 'どこに いるのかな'];
        const messages = rawMessages.filter(msg => {
            const c = msg.content || '';
            return !IGNORED_PHRASES.some(phrase => c.includes(phrase));
        });

        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);

        if (messages.length === 0) {
            listEl.innerHTML = `<p class="text-muted" style="padding: 10px; font-size: 0.85rem;">${isKids ? 'メッセージの やりとりは ありませんでした。' : 'チャットのやり取りはありませんでした。'}</p>`;
            return;
        }

        const mapType = this.reviewData?.room?.map_type || '3x3';
        const mapTheme = this.reviewData?.room?.map_theme || 'residential';
        const goalNode = this.reviewData?.room?.victim_goal_node || this.getDefaultNodes(mapType).goal;

        messages.forEach(msg => {
            const isSystem = msg.role === 'system' || msg.player_id === 'system';
            const item = document.createElement('div');
            item.className = `review-chat-card role-${isSystem ? 'system' : (msg.role === 'criminal' ? 'criminal' : 'victim')}`;
            item.style.cursor = 'pointer';

            const elapsed = typeof msg.elapsed_seconds === 'number' ? Math.max(0, msg.elapsed_seconds) : 0;
            const timeStr = `${Math.floor(elapsed / 60)}:${(elapsed % 60).toString().padStart(2, '0')}`;
            const safeSender = this.escapeHtml(msg.sender_name || (isSystem ? '防犯システム' : ''));
            const safeContent = this.escapeHtml(msg.content || '');

            if (isSystem) {
                item.innerHTML = `
                    <div class="review-chat-header">
                        <span class="review-sender">${safeSender}</span>
                        <span class="review-time">${timeStr}</span>
                    </div>
                    <div class="review-bubble">${safeContent}</div>
                `;
            } else {
                const roleLabel = msg.role === 'criminal'
                    ? (isKids ? 'おうがわ' : '犯罪者')
                    : (isKids ? 'にげるがわ' : '被害者');
                const actualNode = msg.sender_node_at_time
                    ? (window.languageManager
                        ? window.languageManager.getNodeName(msg.sender_node_at_time, msg.sender_node_at_time, mapType, mapTheme, goalNode)
                        : (window.mapManager.nodes[msg.sender_node_at_time]?.name || msg.sender_node_at_time))
                    : (isKids ? 'ふめい' : '不明');
                const safeNode = this.escapeHtml(actualNode);
                const locPrefix = isKids ? 'おくったときの ばしょ:' : '発言時の実際の位置:';
                const jumpHint = isKids ? 'タップで みる ›' : 'タップしてマップで確認 ›';

                item.innerHTML = `
                    <div class="review-chat-header">
                        <span class="review-sender">${safeSender}・${roleLabel}</span>
                        <span class="review-time">${timeStr}</span>
                    </div>
                    <div class="review-bubble">「${safeContent}」</div>
                    <div class="review-truth-tag" style="background:#eff6ff; color:#1d4ed8; padding:4px 8px; border-radius:6px; font-size:0.82rem; margin-top:4px;">
                        ${locPrefix} <strong>${safeNode}</strong> <span style="font-size:0.75rem; color:#60a5fa; margin-left:4px;">${jumpHint}</span>
                    </div>
                `;
            }

            item.addEventListener('click', () => {
                this.openMapReplay(false);
                this.jumpToMessage(msg);
            });

            listEl.appendChild(item);
        });
    }

    // 教育的振り返りコンテンツ
    renderEducationalTakeaways(winner, myRole, showBlockHighlight = false, isPerfectTracking = false) {
        const takeawayEl = document.getElementById('reviewTakeawayContent');
        if (!takeawayEl) return;

        const lm = window.languageManager;
        const isKids = !!(lm && lm.isKidsMode);

        let tipsHtml = '';

        if (isKids) {
            if (isPerfectTracking && winner === 'criminal') {
                tipsHtml += `
                    <div class="takeaway-box takeaway-reveal">
                        <h4>たねあかし：じつは ばしょが ずっと みえていました</h4>
                        <p>このモードでは、あいては あなたの いまの ばしょと つぎの うごきを すべて しっていて、<strong>ブロックしないかぎり 100% つかまる スタートばしょ</strong>から はじまっていました。あやしい あいてと つながりつづけると どこへ にげても おいつかれます。つぎは すぐに ブロックを つかってみよう！</p>
                    </div>
                `;
            } else if (isPerfectTracking && winner === 'victim' && this.wasBlocked) {
                tipsHtml += `
                    <div class="takeaway-box takeaway-success">
                        <h4>100% つかまる わなを ブロックで とっぱ！</h4>
                        <p>じつは このゲーム、さいしょは <strong>ブロックしなければ 100% つかまる はいち</strong>でした。あいての ついせきを ブロックで たちきったからこそ にげきれました！</p>
                    </div>
                `;
            } else if (showBlockHighlight) {
                tipsHtml += `
                    <div class="takeaway-box takeaway-success">
                        <h4>すばらしい判断：あやしい相手をブロック！</h4>
                        <p>ネットで しりあった しらないひとから あやしいメッセージが きたら、<strong>「あいての おねがいを きかずに、すぐに ブロックして にげる」</strong>ことが いちばん あんぜんです。じぶんの みを まもって にげきれましたね！</p>
                    </div>
                `;
            }

            tipsHtml += `
                <div class="takeaway-box">
                    <h4>メッセージと ほんとうの ばしょ</h4>
                    <p>あいては「すぐ あえるよ」「あやしいひとじゃ ないよ」と やさしいフリをして ウソをついていませんでしたか？<br>
                    ネットでは、あいての ことばを そのまま しんじないことが たいせつです。</p>
                </div>
                <div class="takeaway-box">
                    <h4>こわい目に遭わないための3つのお約束</h4>
                    <p>
                        ① <strong>いまいる ばしょや なまえ・しゃしんを ぜったいに おしえない</strong><br>
                        ② <strong>あやしいと おもったら すぐに「ブロック」する</strong><br>
                        ③ <strong>ひとりで なやまないで、おうちのひとや せんせいに そうだんする</strong>
                    </p>
                </div>
            `;
        } else {
            if (isPerfectTracking && winner === 'criminal') {
                tipsHtml += `
                    <div class="takeaway-box takeaway-reveal">
                        <h4>種明かし：argmax 完全追跡モードの仕組み</h4>
                        <p>この対局では、AIはあなたの現在地と次の一手をリアルタイムで把握し、<strong>ブロックを実行しない限りどの経路を選んでも100%捕獲される初期配置</strong>から追跡していました。悪意ある相手に位置情報を握られた状態では逃げ切れません。怪しいと感じた瞬間にブロックで通信を遮断することが唯一の突破口です。</p>
                    </div>
                `;
            } else if (isPerfectTracking && winner === 'victim' && this.wasBlocked) {
                tipsHtml += `
                    <div class="takeaway-box takeaway-success">
                        <h4>完全追跡モードをブロックで逆転突破！</h4>
                        <p>この対局は、<strong>ブロックしなければ100%捕獲される完全追跡配置</strong>で開始されていました。相手の監視・誘導に気づき、即座にブロックで追跡を断ち切った判断が勝利につながりました。</p>
                    </div>
                `;
            } else if (showBlockHighlight) {
                tipsHtml += `
                    <div class="takeaway-box takeaway-success">
                        <h4>的確な防犯判断：不審な相手をブロックして逃走成功</h4>
                        <p>不審な言動や誘導を受けた際、<strong>相手のペースに巻き込まれずブロックして連絡を断ち、安全な場所まで距離を取る</strong>ことが自己防衛の基本です。</p>
                    </div>
                `;
            }

            tipsHtml += `
                <div class="takeaway-box">
                    <h4>チャットと真実のギャップ</h4>
                    <p>相手はチャットで安心させる言葉や嘘の居場所を伝えていませんでしたか？
                    ネット上では相手の言葉を鵜呑みにせず、なぜその質問や発言をしたのかを客観的に見極めるリテラシーが求められます。</p>
                </div>
                <div class="takeaway-box">
                    <h4>被害に遭わないための3大原則</h4>
                    <p>
                        ① <strong>居場所や個人情報を安易に教えない</strong><br>
                        ② <strong>違和感を覚えたら即座にブロック・通報する</strong><br>
                        ③ <strong>一人で悩まずに周囲の大人や警察へ相談する</strong>
                    </p>
                </div>
            `;
        }

        takeawayEl.innerHTML = tipsHtml;
    }

    startReplay() {
        if (this.isPlayingReplay || this.timelineEvents.length === 0) return;
        this.isPlayingReplay = true;

        const playBtn = document.getElementById('btnReplayPlayPause');
        if (playBtn) {
            playBtn.textContent = window.languageManager ? window.languageManager.t('btnReplayPause') : '一時停止';
        }

        if (this.currentStepIndex >= this.timelineEvents.length - 1) {
            this.setTimelineStep(0);
        }

        this.replayTimer = setInterval(() => {
            if (this.currentStepIndex < this.timelineEvents.length - 1) {
                this.setTimelineStep(this.currentStepIndex + 1);
            } else {
                this.pauseReplay();
            }
        }, 1100);
    }

    pauseReplay() {
        this.isPlayingReplay = false;
        if (this.replayTimer) {
            clearInterval(this.replayTimer);
            this.replayTimer = null;
        }
        const playBtn = document.getElementById('btnReplayPlayPause');
        if (playBtn) {
            playBtn.textContent = window.languageManager ? window.languageManager.t('btnReplayPlay') : '再生';
        }
    }

    toggleReplay() {
        if (this.isPlayingReplay) {
            this.pauseReplay();
        } else {
            this.startReplay();
        }
    }

    prevStep() {
        this.pauseReplay();
        this.setTimelineStep(this.currentStepIndex - 1);
    }

    nextStep() {
        this.pauseReplay();
        this.setTimelineStep(this.currentStepIndex + 1);
    }
}

// グローバルインスタンス
window.resultManager = new ResultManager();
