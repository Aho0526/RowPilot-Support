/**
 * ゲーム全体進行管理 (game.js) - ターン制心理戦
 */

class GameManager {
    constructor() {
        this.roomId = null;
        this.playerId = null;
        this.role = 'victim';
        this.mapType = '3x3';
        this.mapTheme = 'residential';
        this.isAiMode = false;

        this.pollTimer = null;
        this.countdownTimer = null;
        this.syncInFlight = false;

        this.goalNodeId = 'node_3_3';
        this.isGameOver = false;
        this.isChatBlocked = false;

        this.currentTurn = 1;
        this.maxTurns = 12;
        this.remainingTime = 900;
        this.isWaitingOpponent = false;
        this.lastResolvedTurn = 1;

        // 初期3秒ピープ制御
        this.peekBannerTimer = null;
        this.localPeekStarted = false;
        this.localPeekActive = false;
        this.cachedPeekOpponentNode = null;
        this.lastServerInitialPeek = false;

        // 回線切断監視
        this.disconnectTimer = null;
        this.disconnectSecondsLeft = 30;
        this.isOpponentDisconnected = false;
    }

    init() {
        if (window.languageManager) {
            window.languageManager.init();
        }

        this.bindGlobalEvents();

        const chatContainer = document.getElementById('chatMessagesList');
        window.chatManager.init(
            chatContainer,
            () => this.handleBlockCriminal(),
            (text) => this.handleInstantChatSend(text)
        );

        window.roomManager.init((roomId, playerId, role, mapType, isAiMode, mapTheme) => {
            this.startGame(roomId, playerId, role, mapType, isAiMode, mapTheme);
        });

        const btnSound = document.getElementById('btnToggleSound');
        if (btnSound) {
            btnSound.addEventListener('click', () => {
                const enabled = window.soundManager.toggle();
                const dict = window.languageManager
                    ? window.languageManager.dictionary[window.languageManager.isKidsMode ? 'kids' : 'default']
                    : null;
                btnSound.textContent = enabled
                    ? (dict ? dict.btnSoundOn : '音: ON')
                    : (dict ? dict.btnSoundOff : '音: OFF');
                this.syncSettingsModalUI();
            });
        }

        this.bindSettingsModal();

        window.addEventListener('kidsModeChanged', () => {
            this.refreshGameModeTexts();
            this.syncSettingsModalUI();
        });

        window.addEventListener('aiSettingsChanged', () => {
            this.syncSettingsModalUI();
        });

        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('autoplay') === 'solo') {
            setTimeout(() => {
                const btnSolo = document.getElementById('btnPlaySolo');
                if (btnSolo) btnSolo.click();
            }, 300);
        } else if (urlParams.get('screen') === 'pvp') {
            setTimeout(() => {
                const btnPvp = document.getElementById('btnPlayPvp');
                if (btnPvp) btnPvp.click();
            }, 300);
        } else if (urlParams.get('screen') === 'game') {
            window.roomManager.handleStartSoloAi('3x3', 'residential');
        } else if (urlParams.get('screen') === 'rules') {
            setTimeout(() => {
                const btnRules = document.getElementById('btnHowToPlay');
                if (btnRules) btnRules.click();
            }, 300);
        }
    }

    bindSettingsModal() {
        const modal = document.getElementById('modalSettings');
        const btnOpen = document.getElementById('btnOpenSettings');
        const btnOpenFromSolo = document.getElementById('btnOpenAdvancedFromSolo');
        const btnClose = document.getElementById('btnCloseSettings');
        const detailsEl = document.getElementById('advancedSettingsDetails');
        const soloModal = document.getElementById('modalSoloMapSelect');

        this.returnToSoloAfterSettings = false;

        const openSettings = (expandAdvanced = false, fromSolo = false) => {
            if (!modal) return;
            this.returnToSoloAfterSettings = Boolean(fromSolo);
            if (fromSolo && soloModal) {
                soloModal.classList.add('hidden');
            }
            if (detailsEl) {
                detailsEl.open = Boolean(expandAdvanced);
            }
            this.syncSettingsModalUI();
            modal.classList.remove('hidden');
        };

        const closeSettings = () => {
            if (!modal) return;
            modal.classList.add('hidden');
            if (this.returnToSoloAfterSettings && soloModal) {
                soloModal.classList.remove('hidden');
            }
            this.returnToSoloAfterSettings = false;
        };

        if (btnOpen) {
            btnOpen.addEventListener('click', () => openSettings(false, false));
        }
        if (btnOpenFromSolo) {
            btnOpenFromSolo.addEventListener('click', () => openSettings(true, true));
        }
        if (btnClose) {
            btnClose.addEventListener('click', closeSettings);
        }
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) closeSettings();
            });
        }

        const kidsToggle = document.getElementById('settingKidsToggle');
        if (kidsToggle) {
            kidsToggle.addEventListener('change', () => {
                if (window.languageManager && window.languageManager.isKidsMode !== kidsToggle.checked) {
                    window.languageManager.toggleKidsMode();
                }
            });
        }

        const soundToggle = document.getElementById('settingSoundToggle');
        if (soundToggle) {
            soundToggle.addEventListener('change', () => {
                if (window.soundManager && window.soundManager.enabled !== soundToggle.checked) {
                    const enabled = window.soundManager.toggle();
                    const btnSound = document.getElementById('btnToggleSound');
                    if (btnSound) {
                        const dict = window.languageManager
                            ? window.languageManager.dictionary[window.languageManager.isKidsMode ? 'kids' : 'default']
                            : null;
                        btnSound.textContent = enabled
                            ? (dict ? dict.btnSoundOn : '音: ON')
                            : (dict ? dict.btnSoundOff : '音: OFF');
                    }
                }
            });
        }

        document.querySelectorAll('input[name="aiEngine"]').forEach((radio) => {
            radio.addEventListener('change', () => {
                if (radio.checked && window.aiCriminal) {
                    window.aiCriminal.updateSettings({ engine: radio.value });
                }
            });
        });

        document.querySelectorAll('[data-ai-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const preset = btn.getAttribute('data-ai-preset');
                if (preset && window.aiCriminal) {
                    window.aiCriminal.applyPreset(preset);
                }
            });
        });

        const tempRange = document.getElementById('aiTempRange');
        if (tempRange) {
            tempRange.addEventListener('input', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.updateSettings({ temperature: parseFloat(tempRange.value), preset: 'custom' });
                }
            });
        }

        const detToggle = document.getElementById('aiDeterministicToggle');
        if (detToggle) {
            detToggle.addEventListener('change', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.updateSettings({ deterministic: detToggle.checked, preset: 'custom' });
                }
            });
        }

        const blunderRange = document.getElementById('aiBlunderRange');
        if (blunderRange) {
            blunderRange.addEventListener('input', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.updateSettings({ blunderProb: Number(blunderRange.value) / 100, preset: 'custom' });
                }
            });
        }

        const nearRange = document.getElementById('aiChatNearRange');
        if (nearRange) {
            nearRange.addEventListener('input', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.updateSettings({ chatNearThreshold: Number(nearRange.value) / 100, preset: 'custom' });
                }
            });
        }

        const delayRange = document.getElementById('aiDelayRange');
        if (delayRange) {
            delayRange.addEventListener('input', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.updateSettings({ thinkDelayMs: Number(delayRange.value), preset: 'custom' });
                }
            });
        }

        const autoKidsToggle = document.getElementById('aiAutoKidsToggle');
        if (autoKidsToggle) {
            autoKidsToggle.addEventListener('change', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.updateSettings({ autoKidsOverride: autoKidsToggle.checked });
                }
            });
        }

        const btnReset = document.getElementById('btnResetAiSettings');
        if (btnReset) {
            btnReset.addEventListener('click', () => {
                if (window.aiCriminal) {
                    window.aiCriminal.resetSettings();
                }
            });
        }

        this.syncSettingsModalUI();
    }

    syncSettingsModalUI() {
        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
        const kidsToggle = document.getElementById('settingKidsToggle');
        if (kidsToggle) kidsToggle.checked = isKids;

        const soundToggle = document.getElementById('settingSoundToggle');
        if (soundToggle && window.soundManager) {
            soundToggle.checked = Boolean(window.soundManager.enabled);
        }

        if (!window.aiCriminal || typeof window.aiCriminal.getSettings !== 'function') return;
        const s = window.aiCriminal.getSettings();
        const eff = window.aiCriminal.getEffectiveConfig(isKids);
        const isHeuristic = s.engine === 'heuristic';

        const rlRadio = document.getElementById('aiEngineRl');
        const heurRadio = document.getElementById('aiEngineHeuristic');
        if (rlRadio) rlRadio.checked = !isHeuristic;
        if (heurRadio) heurRadio.checked = isHeuristic;

        document.querySelectorAll('[data-ai-preset]').forEach((btn) => {
            btn.classList.toggle('is-active', !isHeuristic && btn.getAttribute('data-ai-preset') === s.preset);
        });
        const customTag = document.getElementById('presetCustomTag');
        if (customTag) {
            customTag.classList.toggle('is-active', !isHeuristic && s.preset === 'custom');
        }

        const tempRange = document.getElementById('aiTempRange');
        const tempValue = document.getElementById('aiTempValue');
        if (tempRange) tempRange.value = s.temperature.toFixed(2);
        if (tempValue) {
            tempValue.textContent = s.deterministic ? 'argmax' : s.temperature.toFixed(2);
        }

        const detToggle = document.getElementById('aiDeterministicToggle');
        if (detToggle) detToggle.checked = s.deterministic;

        const blunderRange = document.getElementById('aiBlunderRange');
        const blunderValue = document.getElementById('aiBlunderValue');
        const blunderPct = Math.round(s.blunderProb * 100);
        if (blunderRange) blunderRange.value = String(blunderPct);
        if (blunderValue) blunderValue.textContent = `${blunderPct}%`;

        const nearRange = document.getElementById('aiChatNearRange');
        const nearValue = document.getElementById('aiChatNearValue');
        const nearPct = Math.round(s.chatNearThreshold * 100);
        if (nearRange) nearRange.value = String(nearPct);
        if (nearValue) nearValue.textContent = `${nearPct}%`;

        const delayRange = document.getElementById('aiDelayRange');
        const delayValue = document.getElementById('aiDelayValue');
        if (delayRange) delayRange.value = String(s.thinkDelayMs);
        if (delayValue) delayValue.textContent = `${s.thinkDelayMs} ms`;

        const autoKidsToggle = document.getElementById('aiAutoKidsToggle');
        if (autoKidsToggle) autoKidsToggle.checked = s.autoKidsOverride;

        const notice = document.getElementById('kidsOverrideNotice');
        if (notice) notice.classList.toggle('hidden', !eff.isKidsOverridden);

        const advPresetGroup = document.getElementById('advPresetGroup');
        const advTempGroup = document.getElementById('advTempGroup');
        const advDetGroup = document.getElementById('advDetGroup');
        const advNearGroup = document.getElementById('advNearGroup');
        if (advPresetGroup) advPresetGroup.classList.toggle('is-dimmed', isHeuristic);
        if (advDetGroup) advDetGroup.classList.toggle('is-dimmed', isHeuristic);
        if (advNearGroup) advNearGroup.classList.toggle('is-dimmed', isHeuristic);
        if (advTempGroup) advTempGroup.classList.toggle('is-dimmed', isHeuristic || s.deterministic);

        const statusEl = document.getElementById('aiModelStatusText');
        if (statusEl) {
            const loaded = window.aiCriminal.getLoadedModels();
            if (window.aiCriminal.hasLoadFailure) {
                statusEl.textContent = 'RL-192u · 準備中';
            } else if (isHeuristic) {
                statusEl.textContent = '従来ロジック · 準備完了';
            } else {
                const statusText = loaded.length > 0 ? `読込済: ${loaded.join(', ')}` : '準備完了';
                statusEl.textContent = `RL-192u · ${statusText}`;
            }
        }

        const soloSummary = document.getElementById('soloAiSummaryText');
        if (soloSummary) {
            if (isHeuristic) {
                soloSummary.textContent = '対戦相手: 従来ロジック';
            } else if (eff.isKidsOverridden) {
                soloSummary.textContent = `対戦相手: 強化学習モデル / こども調整 T=${eff.temperature.toFixed(1)}`;
            } else if (eff.deterministic) {
                soloSummary.textContent = `対戦相手: 強化学習モデル / argmax`;
            } else {
                const bPct = Math.round(eff.blunderProb * 100);
                soloSummary.textContent = bPct > 0
                    ? `対戦相手: 強化学習モデル / T=${eff.temperature.toFixed(2)} ランダム${bPct}%`
                    : `対戦相手: 強化学習モデル / T=${eff.temperature.toFixed(2)}`;
            }
        }
    }

    hasOpenModal() {
        const openModal = document.querySelector('.modal-backdrop:not(.hidden)');
        if (openModal) return true;
        const openSheet = document.querySelector('#instaBlockSheetBackdrop:not(.hidden)');
        return !!openSheet;
    }

    isGameScreenVisible() {
        const screenGame = document.getElementById('screenGame');
        return !!(screenGame && !screenGame.classList.contains('hidden'));
    }

    renderTurnTimerText() {
        const turnEl = document.getElementById('gameTurnDisplay');
        if (!turnEl) return;
        const lm = window.languageManager;
        const rem = Math.max(0, this.remainingTime != null ? this.remainingTime : 900);
        const remText = `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`;
        if (lm) {
            turnEl.textContent = lm.t('turnDisplayFormat')
                .replace('{current}', this.currentTurn || 1)
                .replace('{remaining}', remText);
        } else {
            turnEl.textContent = `第 ${this.currentTurn || 1} ターン / 残り ${remText}`;
        }
    }

    refreshWaitingSubText() {
        const subEl = document.querySelector('#turnWaitingPhase .waiting-text-group span');
        if (!subEl) return;
        const lm = window.languageManager;
        if (this.isChatBlocked) {
            subEl.textContent = lm
                ? lm.t('turnWaitingBlockedSub')
                : '相手が決めるまで移動は保留されます。ブロック済みのためチャットは停止中です。';
        } else {
            subEl.textContent = lm
                ? lm.t('turnWaitingNoticeSub')
                : '相手が決めるまで移動は保留されます。スマホからチャット送信も可能です！';
        }
    }

    refreshGameModeTexts() {
        if (!window.languageManager) return;
        const lm = window.languageManager;

        const roleBadge = document.getElementById('gameHeaderRoleBadge');
        if (roleBadge && this.role) {
            roleBadge.textContent = this.role === 'victim' ? lm.t('roleBadgeVictim') : lm.t('roleBadgeCriminal');
        }

        this.renderTurnTimerText();

        // 相手待ち / 自ターン / 終了バッジ
        const statusBadge = document.getElementById('gameTurnStatusBadge');
        if (statusBadge) {
            if (this.isGameOver) {
                statusBadge.textContent = lm.isKidsMode ? 'おわり' : '対戦終了';
            } else {
                statusBadge.textContent = this.isWaitingOpponent ? lm.t('turnBadgeWaiting') : lm.t('turnBadgeMyTurn');
            }
        }

        const locNameEl = document.getElementById('currentLocationName');
        if (locNameEl && window.playerManager.currentNode) {
            locNameEl.textContent = window.mapManager.getNodeDisplayName(window.playerManager.currentNode);
        }

        const selectedNameEl = document.getElementById('selectedNodeName');
        if (selectedNameEl) {
            if (window.playerManager.selectedNextNode) {
                selectedNameEl.textContent = window.mapManager.getNodeDisplayName(window.playerManager.selectedNextNode);
            } else {
                selectedNameEl.textContent = lm.t('selectedNodeEmpty');
            }
        }

        const peekTextEl = document.getElementById('peekBannerText');
        if (peekTextEl && this.role) {
            peekTextEl.textContent = this.role === 'victim' ? lm.t('peekVictim') : lm.t('peekCriminal');
        }

        this.refreshWaitingSubText();

        if (window.mapManager) {
            window.mapManager.refreshTexts();
        }
        if (window.chatManager) {
            window.chatManager.refreshTexts();
        }
    }

    bindGlobalEvents() {
        // キーボード操作
        window.addEventListener('keydown', (e) => {
            if (!this.isGameScreenVisible() || this.hasOpenModal()) return;
            if (this.isGameOver || this.isWaitingOpponent) return;
            if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
                return;
            }

            if (e.key === 'Enter') {
                if (window.playerManager.selectedNextNode) {
                    e.preventDefault();
                    this.handleCommitTurn();
                }
                return;
            }

            const current = window.playerManager.currentNode;
            if (!current) return;

            const validMoves = window.mapManager.getValidMoves(current);
            const currNode = window.mapManager.nodes[current];
            if (!currNode) return;

            let targetNodeId = null;
            if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
                targetNodeId = validMoves.find(n => window.mapManager.nodes[n].row === currNode.row - 1 && window.mapManager.nodes[n].col === currNode.col);
            } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
                targetNodeId = validMoves.find(n => window.mapManager.nodes[n].row === currNode.row + 1 && window.mapManager.nodes[n].col === currNode.col);
            } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
                targetNodeId = validMoves.find(n => window.mapManager.nodes[n].col === currNode.col - 1 && window.mapManager.nodes[n].row === currNode.row);
            } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
                targetNodeId = validMoves.find(n => window.mapManager.nodes[n].col === currNode.col + 1 && window.mapManager.nodes[n].row === currNode.row);
            }

            if (targetNodeId) {
                e.preventDefault();
                this.handleNodeClick(targetNodeId);
            }
        });

        const btnCommit = document.getElementById('btnCommitTurn');
        if (btnCommit) {
            btnCommit.addEventListener('click', () => this.handleCommitTurn());
        }

        const btnReturnHome = document.getElementById('btnReturnHome');
        if (btnReturnHome) {
            btnReturnHome.addEventListener('click', () => {
                this.returnToTitle();
            });
        }

        const btnAbandonManual = document.getElementById('btnAbandonGameManual');
        if (btnAbandonManual) {
            btnAbandonManual.addEventListener('click', async () => {
                this.stopDisconnectCountdown();
                const modal = document.getElementById('modalDisconnectWait');
                if (modal) modal.classList.add('hidden');
                await this.handleAbandonSession('相手の通信切断によりセッションを終了しました');
            });
        }

        const btnQuitGame = document.getElementById('btnQuitGame');
        const modalQuitConfirm = document.getElementById('modalQuitConfirm');
        const btnCancelQuit = document.getElementById('btnCancelQuit');
        const btnConfirmQuit = document.getElementById('btnConfirmQuit');

        if (btnQuitGame && modalQuitConfirm) {
            btnQuitGame.addEventListener('click', () => {
                if (this.isGameOver) {
                    // リプレイ中は降伏確認を出さずにそのままタイトルへ戻る
                    this.returnToTitle();
                    return;
                }
                modalQuitConfirm.classList.remove('hidden');
            });
        }
        if (btnCancelQuit && modalQuitConfirm) {
            btnCancelQuit.addEventListener('click', () => {
                modalQuitConfirm.classList.add('hidden');
            });
        }
        if (btnConfirmQuit && modalQuitConfirm) {
            btnConfirmQuit.addEventListener('click', async () => {
                modalQuitConfirm.classList.add('hidden');
                await this.handleQuitGame();
            });
        }
    }

    stopPeekBanner(rerenderMap = false) {
        if (this.peekBannerTimer) {
            clearInterval(this.peekBannerTimer);
            this.peekBannerTimer = null;
        }
        const wasActive = this.localPeekActive;
        this.localPeekActive = false;
        this.cachedPeekOpponentNode = null;

        const peekBanner = document.getElementById('initialPeekBanner');
        if (peekBanner) peekBanner.classList.add('hidden');

        if (rerenderMap && wasActive && !this.isGameOver && window.playerManager.currentNode) {
            const validMoves = window.mapManager.getValidMoves(window.playerManager.currentNode);
            window.mapManager.updateDisplay({
                myNodeId: window.playerManager.currentNode,
                myRole: this.role,
                selectedNextNodeId: window.playerManager.selectedNextNode,
                opponentNodeId: null,
                goalNodeId: this.goalNodeId,
                validMoveNodeIds: this.isWaitingOpponent ? [] : validMoves,
                myTrail: window.playerManager.trail,
                isInitialPeek: false
            });
        }
    }

    startPeekBannerCountdown() {
        this.localPeekStarted = true;
        this.localPeekActive = true;

        const peekBanner = document.getElementById('initialPeekBanner');
        const peekTextEl = document.getElementById('peekBannerText');
        const lm = window.languageManager;
        if (!peekBanner) return;

        peekBanner.classList.remove('hidden');
        if (this.role === 'victim') {
            peekBanner.classList.remove('peek-criminal');
            if (peekTextEl) {
                peekTextEl.textContent = lm ? lm.t('peekVictim') : '双方の初期位置はこの通りです。犯罪者から逃れ、目的地へ向かいましょう。';
            }
        } else {
            peekBanner.classList.add('peek-criminal');
            if (peekTextEl) {
                peekTextEl.textContent = lm ? lm.t('peekCriminal') : '双方の初期位置はこの通りです。チャット等を駆使して相手を襲いましょう。';
            }
        }

        let peekSec = 3;
        const countEl = peekBanner.querySelector('.peek-countdown');
        if (countEl) countEl.textContent = peekSec;

        if (this.peekBannerTimer) clearInterval(this.peekBannerTimer);
        this.peekBannerTimer = setInterval(() => {
            peekSec--;
            if (peekSec > 0) {
                if (countEl) countEl.textContent = peekSec;
            } else {
                this.stopPeekBanner(true);
            }
        }, 1000);
    }

    resetAllGameUI() {
        this.stopPolling();
        this.stopCountdownTimer();
        this.stopDisconnectCountdown();
        this.stopPeekBanner(false);
        this.localPeekStarted = false;
        this.lastServerInitialPeek = false;
        this.isOpponentDisconnected = false;
        this.isChatBlocked = false;

        if (window.aiCriminal) window.aiCriminal.stop();
        if (window.resultManager && window.resultManager.reset) {
            window.resultManager.reset();
        }
        if (window.chatManager && window.chatManager.reset) {
            window.chatManager.reset();
        }

        const resultModal = document.getElementById('resultModal');
        const disconnectModal = document.getElementById('modalDisconnectWait');
        const quitModal = document.getElementById('modalQuitConfirm');
        if (resultModal) resultModal.classList.add('hidden');
        if (disconnectModal) disconnectModal.classList.add('hidden');
        if (quitModal) quitModal.classList.add('hidden');

        const turnPanel = document.getElementById('turnActionPanel');
        const replayPanel = document.getElementById('replayControllerPanel');
        if (turnPanel) turnPanel.classList.remove('hidden');
        if (replayPanel) replayPanel.classList.add('hidden');
    }

    returnToTitle() {
        this.isGameOver = true;
        this.resetAllGameUI();
        this.roomId = null;
        this.playerId = null;
        if (window.roomManager) {
            window.roomManager.stopLobbyPolling();
            window.roomManager.roomId = null;
        }
        if (window.playerManager) {
            window.playerManager.reset();
        }
        window.apiService.setLocalUpdateCallback(null);

        document.getElementById('screenGame').classList.add('hidden');
        document.getElementById('screenLobby').classList.add('hidden');
        document.getElementById('screenPvpSelect').classList.add('hidden');
        document.getElementById('screenTitle').classList.remove('hidden');
    }

    // 対戦中の終了処理
    async handleQuitGame() {
        const wasAlreadyFinished = this.isGameOver;
        const targetRoomId = this.roomId;
        const targetPlayerId = this.playerId;
        const wasAi = this.isAiMode;

        this.isGameOver = true;
        this.stopPolling();
        this.stopCountdownTimer();
        this.stopDisconnectCountdown();
        this.stopPeekBanner(false);

        if (!wasAlreadyFinished && !wasAi && targetRoomId && targetPlayerId) {
            try {
                // 降伏した本人として自分の playerId を送信し、サーバー側で相手を勝者にする
                await window.apiService.abandonGame(targetRoomId, targetPlayerId, '相手が降伏したため勝利！', true);
            } catch (e) {
                console.error('Surrender error:', e);
            }
        }

        this.returnToTitle();
    }

    // ゲーム開始
    async startGame(roomId, playerId, role, mapType, isAiMode, mapTheme = 'residential') {
        this.resetAllGameUI();

        this.roomId = roomId;
        this.playerId = playerId;
        this.role = role;
        this.mapType = mapType || '3x3';
        this.mapTheme = mapTheme || 'residential';
        this.isAiMode = !!isAiMode;
        this.isGameOver = false;
        this.isWaitingOpponent = false;
        this.currentTurn = 1;
        this.lastResolvedTurn = 1;
        this.remainingTime = 900;
        this.syncInFlight = false;

        if (window.playerManager.myId !== playerId) {
            window.playerManager.setMe(playerId, 'あなた', role, null);
        } else {
            window.playerManager.selectedNextNode = null;
            window.playerManager.isBlocked = false;
        }

        const titleEl = document.getElementById('screenTitle');
        const pvpEl = document.getElementById('screenPvpSelect');
        const lobbyEl = document.getElementById('screenLobby');
        if (titleEl) titleEl.classList.add('hidden');
        if (pvpEl) pvpEl.classList.add('hidden');
        if (lobbyEl) lobbyEl.classList.add('hidden');
        document.getElementById('screenGame').classList.remove('hidden');

        document.getElementById('gameHeaderRoomId').textContent = roomId;
        const roleBadge = document.getElementById('gameHeaderRoleBadge');
        const lm = window.languageManager;
        roleBadge.textContent = role === 'victim'
            ? (lm ? lm.t('roleBadgeVictim') : '逃走側 (被害者)')
            : (lm ? lm.t('roleBadgeCriminal') : '追跡側 (犯罪者)');
        roleBadge.className = `role-badge badge-${role}`;

        // 被害者のみブロック操作を表示
        window.chatManager.setRolePermissions(role);
        window.chatManager.setBlockedState(false);
        window.chatManager.setSessionStartTime(Date.now());
        window.chatManager.updateContextualChips({
            role: this.role,
            mapType: this.mapType,
            mapTheme: this.mapTheme,
            currentTurn: 1,
            currentNode: window.playerManager.currentNode,
            goalNode: this.goalNodeId,
            lastOpponentMessage: ''
        });

        // 初期プロフィール設定（syncGameState で相手の設定名へ即時更新）
        if (this.isAiMode) {
            window.chatManager.setOpponentProfile('AI潜伏者', '@ai_opponent', 'pic/joho-ranger.png');
        } else {
            window.chatManager.setOpponentProfile('対戦相手', `@room_${String(roomId).toLowerCase()}`, 'pic/joho-ranger.png');
        }

        // マップ初期化と描画
        window.mapManager.initMapData(this.mapType, this.mapTheme);
        const mapContainer = document.getElementById('gameMapContainer');
        window.mapManager.render(mapContainer, (nodeId) => this.handleNodeClick(nodeId));

        if (this.isAiMode) {
            window.aiCriminal.start(roomId);
        }

        // ローカル2タブ対戦用の BroadcastChannel 即時同期を接続
        window.apiService.setLocalUpdateCallback(() => {
            if (!this.isGameOver && this.roomId) {
                this.syncGameState();
            }
        });

        this.setWaitingOpponentState(false);
        this.resetTurnUI();
        this.refreshWaitingSubText();
        await this.syncGameState();
        this.startPolling();
        this.startCountdownTimer();
    }

    startPolling() {
        this.stopPolling();
        this.pollTimer = setInterval(() => {
            this.syncGameState();
        }, 1200);
    }

    stopPolling() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    startCountdownTimer() {
        this.stopCountdownTimer();
        this.countdownTimer = setInterval(() => {
            if (this.isGameOver) return;
            if (this.remainingTime > 0) {
                this.remainingTime--;
                this.renderTurnTimerText();
            }
        }, 1000);
    }

    stopCountdownTimer() {
        if (this.countdownTimer) {
            clearInterval(this.countdownTimer);
            this.countdownTimer = null;
        }
    }

    // ゲーム状態同期
    async syncGameState() {
        if (!this.roomId || !this.playerId || this.syncInFlight) return;
        this.syncInFlight = true;

        try {
            const state = await window.apiService.getGameState(this.roomId, this.playerId);
            if (!state || !state.room || !this.roomId) return;

            if (typeof window.updateConnectionBadgeUI === 'function') {
                window.updateConnectionBadgeUI();
            }

            const room = state.room;
            this.goalNodeId = room.victimGoalNode;
            this.currentTurn = room.currentTurn || 1;
            this.maxTurns = room.maxTurns || 12;
            this.remainingTime = (room.remainingTime != null) ? room.remainingTime : (room.timeLimit || 900);
            this.lastServerInitialPeek = !!room.isInitialPeek;

            this.renderTurnTimerText();

            const players = state.players || [];
            const me = players.find(p => p.id === this.playerId);
            const opponent = players.find(p => p.id !== this.playerId);

            if (me && me.currentNode) {
                if (window.playerManager.currentNode !== me.currentNode) {
                    window.playerManager.currentNode = me.currentNode;
                    if (!window.playerManager.trail.includes(me.currentNode)) {
                        window.playerManager.trail.push(me.currentNode);
                    }
                }
            }

            if (opponent) {
                window.playerManager.updateOpponent(opponent);
                const handle = this.isAiMode
                    ? '@ai_opponent'
                    : `@room_${String(this.roomId).toLowerCase()}`;
                window.chatManager.setOpponentProfile(opponent.name, handle, 'pic/joho-ranger.png');
            }

            // ブロック状態を双方のDM画面へ反映
            const blockedNow = !!room.isChatBlocked || players.some(p => p.isBlocked);
            if (this.isChatBlocked !== blockedNow) {
                this.isChatBlocked = blockedNow;
                window.chatManager.setBlockedState(blockedNow);
                this.refreshWaitingSubText();
                if (me) window.playerManager.isBlocked = blockedNow;
            }

            // チャット更新と状況別定型文の同期
            window.chatManager.updateMessages(state.messages, this.playerId, this.role, false);
            const oppMsgs = (state.messages || []).filter(m => m.player_id !== this.playerId && m.role !== 'system' && m.player_id !== 'system');
            const lastOppMsg = oppMsgs.length > 0 ? oppMsgs[oppMsgs.length - 1].content : '';
            window.chatManager.updateContextualChips({
                role: this.role,
                mapType: this.mapType,
                mapTheme: this.mapTheme,
                currentTurn: this.currentTurn,
                currentNode: window.playerManager.currentNode,
                goalNode: this.goalNodeId,
                lastOpponentMessage: lastOppMsg
            });

            // 相手の回線切断監視
            this.checkOpponentConnection(state);

            // 自分のターン準備状態の同期
            const isMyTurnReady = state.myStatus?.isReady;
            const turnNumber = room.currentTurn || 1;

            if (isMyTurnReady) {
                this.setWaitingOpponentState(true);
            } else if (this.isWaitingOpponent) {
                this.setWaitingOpponentState(false);
                this.resetTurnUI();
                this.lastResolvedTurn = turnNumber;
                if (window.soundManager) window.soundManager.playMoveSound();
            }

            // 初期位置3秒ピープ制御
            if (room.status === 'playing' && room.isInitialPeek && turnNumber === 1) {
                if (opponent && opponent.currentNode) {
                    this.cachedPeekOpponentNode = opponent.currentNode;
                }
                if (!this.localPeekStarted && this.cachedPeekOpponentNode) {
                    this.startPeekBannerCountdown();
                }
            } else if (this.localPeekActive && (turnNumber > 1 || room.status === 'finished' || !room.isInitialPeek)) {
                this.stopPeekBanner(false);
            }

            const visibleOpponentNode = room.status === 'finished'
                ? (opponent ? opponent.currentNode : null)
                : (this.localPeekActive ? (opponent?.currentNode || this.cachedPeekOpponentNode) : null);

            const validMoves = window.mapManager.getValidMoves(window.playerManager.currentNode);

            window.mapManager.updateDisplay({
                myNodeId: window.playerManager.currentNode,
                myRole: this.role,
                selectedNextNodeId: window.playerManager.selectedNextNode,
                opponentNodeId: visibleOpponentNode,
                goalNodeId: this.goalNodeId,
                validMoveNodeIds: (this.isWaitingOpponent || room.status === 'finished') ? [] : validMoves,
                myTrail: window.playerManager.trail,
                isInitialPeek: this.localPeekActive && room.status === 'playing'
            });

            const locNameEl = document.getElementById('currentLocationName');
            if (locNameEl && window.playerManager.currentNode) {
                locNameEl.textContent = window.mapManager.getNodeDisplayName(window.playerManager.currentNode);
            }

            // ゲーム終了判定
            if (room.status === 'finished' && !this.isGameOver) {
                this.finishGame(room.winner, room.finishReason);
            }
        } catch (err) {
            console.error('State sync error:', err);
            const headerOnlineBadge = document.getElementById('headerOnlineBadge');
            if (headerOnlineBadge && (!navigator.onLine || err.message?.includes('fetch') || err.message?.includes('NetworkError') || err.message?.includes('Failed to fetch'))) {
                const lm = window.languageManager;
                headerOnlineBadge.textContent = lm ? lm.t('badgeOffline') : '● オフライン';
                headerOnlineBadge.style.color = '#dc2626';
                headerOnlineBadge.style.background = '#fee2e2';
            }
        } finally {
            this.syncInFlight = false;
        }
    }

    finishGame(winner, finishReason) {
        if (this.isGameOver) return;
        this.isGameOver = true;
        this.stopPolling();
        this.stopCountdownTimer();
        this.stopDisconnectCountdown();
        this.stopPeekBanner(false);
        if (this.isAiMode && window.aiCriminal) window.aiCriminal.stop();

        const statusBadge = document.getElementById('gameTurnStatusBadge');
        if (statusBadge) {
            const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
            statusBadge.textContent = isKids ? 'おわり' : '対戦終了';
            statusBadge.style.background = '#f1f5f9';
            statusBadge.style.color = '#475569';
            statusBadge.style.borderColor = '#cbd5e1';
        }

        window.resultManager.showResult(
            this.roomId,
            winner,
            finishReason,
            this.role,
            this.playerId,
            this.isChatBlocked
        );
    }

    // 交差点タップによる移動先選択
    handleNodeClick(targetNodeId) {
        if (this.isGameOver || this.isWaitingOpponent) return;

        const current = window.playerManager.currentNode;
        const validMoves = window.mapManager.getValidMoves(current);
        if (!validMoves.includes(targetNodeId)) return;

        window.playerManager.selectedNextNode = targetNodeId;

        const selectedNameEl = document.getElementById('selectedNodeName');
        if (selectedNameEl) {
            selectedNameEl.textContent = window.mapManager.getNodeDisplayName(targetNodeId);
            selectedNameEl.style.color = '#0284c7';
        }

        // ピープ期間中は相手初期位置マーカーを維持したまま再描画
        window.mapManager.updateDisplay({
            myNodeId: current,
            myRole: this.role,
            selectedNextNodeId: targetNodeId,
            opponentNodeId: this.localPeekActive ? this.cachedPeekOpponentNode : null,
            goalNodeId: this.goalNodeId,
            validMoveNodeIds: validMoves,
            myTrail: window.playerManager.trail,
            isInitialPeek: this.localPeekActive
        });

        if (window.soundManager) window.soundManager.playMoveSound();
        this.updateCommitButtonState();
    }

    updateCommitButtonState() {
        const btnCommit = document.getElementById('btnCommitTurn');
        const selectedNode = window.playerManager.selectedNextNode;
        if (btnCommit) {
            btnCommit.disabled = !selectedNode || this.isWaitingOpponent || this.isGameOver;
        }
    }

    async handleCommitTurn() {
        const selectedNode = window.playerManager.selectedNextNode;
        if (!selectedNode || this.isWaitingOpponent || this.isGameOver) return;

        const instaInput = document.getElementById('instaInputText');
        let chatText = (!this.isChatBlocked && instaInput) ? instaInput.value.trim() : '';
        if (instaInput && chatText) {
            instaInput.value = '';
            const btnSend = document.getElementById('btnSendInstaChat');
            const extraIcons = document.getElementById('instaInputIcons');
            if (btnSend) btnSend.classList.add('hidden');
            if (extraIcons) extraIcons.classList.remove('hidden');
        }

        this.setWaitingOpponentState(true);

        try {
            const res = await window.apiService.submitTurnAction(this.roomId, this.playerId, selectedNode, chatText);

            if (res.turnResolved) {
                this.setWaitingOpponentState(false);
                this.resetTurnUI();
                this.lastResolvedTurn = res.currentTurn || (this.currentTurn + 1);
                if (window.soundManager) window.soundManager.playMoveSound();
            }

            await this.syncGameState();

            if (res.isGameOver && !this.isGameOver) {
                this.finishGame(res.winner, res.finishReason);
            }
        } catch (e) {
            console.error('Turn action error:', e);
            alert('行動の送信に失敗しました: ' + e.message);
            this.setWaitingOpponentState(false);
        }
    }

    setWaitingOpponentState(isWaiting) {
        this.isWaitingOpponent = isWaiting;

        const inputPhase = document.getElementById('turnInputPhase');
        const waitingPhase = document.getElementById('turnWaitingPhase');
        const statusBadge = document.getElementById('gameTurnStatusBadge');
        const btnCommit = document.getElementById('btnCommitTurn');
        const lm = window.languageManager;

        if (isWaiting) {
            if (inputPhase) inputPhase.classList.add('hidden');
            if (waitingPhase) waitingPhase.classList.remove('hidden');
            if (btnCommit) btnCommit.disabled = true;
            if (statusBadge) {
                statusBadge.textContent = lm ? lm.t('turnBadgeWaiting') : '相手の行動待ち…';
                statusBadge.style.background = '#fef3c7';
                statusBadge.style.color = '#b45309';
                statusBadge.style.borderColor = '#fde68a';
            }
        } else {
            if (inputPhase) inputPhase.classList.remove('hidden');
            if (waitingPhase) waitingPhase.classList.add('hidden');
            this.updateCommitButtonState();
            if (statusBadge) {
                statusBadge.textContent = lm ? lm.t('turnBadgeMyTurn') : 'あなたの番';
                statusBadge.style.background = '#e0f2fe';
                statusBadge.style.color = '#0284c7';
                statusBadge.style.borderColor = '#bae6fd';
            }
        }
    }

    resetTurnUI() {
        window.playerManager.selectedNextNode = null;

        const selectedNameEl = document.getElementById('selectedNodeName');
        const lm = window.languageManager;
        if (selectedNameEl) {
            selectedNameEl.textContent = lm ? lm.t('selectedNodeEmpty') : '未選択（交差点をタップ）';
            selectedNameEl.style.color = '#b45309';
        }

        this.updateCommitButtonState();
    }

    checkOpponentConnection(state) {
        if (this.isAiMode || this.isGameOver || !this.roomId) return;

        const oppStatus = state.opponentStatus;
        if (!oppStatus) return;

        const isDisconnected = oppStatus.isDisconnected === true || (oppStatus.lastSeenAgo !== null && oppStatus.lastSeenAgo >= 10);

        if (isDisconnected) {
            if (!this.isOpponentDisconnected) {
                this.isOpponentDisconnected = true;
                this.startDisconnectCountdown();
            }
        } else if (this.isOpponentDisconnected && oppStatus.lastSeenAgo !== null && oppStatus.lastSeenAgo < 6) {
            this.isOpponentDisconnected = false;
            this.stopDisconnectCountdown();
            const modal = document.getElementById('modalDisconnectWait');
            if (modal) modal.classList.add('hidden');
            if (window.chatManager && window.chatManager.showToast) {
                window.chatManager.showToast('相手のインターネット接続が復帰しました');
            }
        }
    }

    startDisconnectCountdown() {
        const modal = document.getElementById('modalDisconnectWait');
        const countdownEl = document.getElementById('disconnectCountdown');
        if (modal) modal.classList.remove('hidden');

        this.disconnectSecondsLeft = 30;
        if (countdownEl) countdownEl.textContent = `${this.disconnectSecondsLeft}秒`;

        if (this.disconnectTimer) clearInterval(this.disconnectTimer);

        this.disconnectTimer = setInterval(async () => {
            this.disconnectSecondsLeft--;
            if (countdownEl) {
                countdownEl.textContent = `${this.disconnectSecondsLeft}秒`;
            }

            if (this.disconnectSecondsLeft <= 0) {
                this.stopDisconnectCountdown();
                if (modal) modal.classList.add('hidden');
                await this.handleAbandonSession('相手の通信切断により勝利！');
            }
        }, 1000);
    }

    stopDisconnectCountdown() {
        if (this.disconnectTimer) {
            clearInterval(this.disconnectTimer);
            this.disconnectTimer = null;
        }
    }

    async handleAbandonSession(reason) {
        if (this.isGameOver) return;
        try {
            const res = await window.apiService.abandonGame(this.roomId, this.playerId, reason, false);
            this.finishGame(res.winner || this.role, res.finishReason || reason);
        } catch (e) {
            this.finishGame(this.role, reason);
        }
    }

    // 被害者によるブロック実行（即勝利はせず、追跡・チャットを遮断して対戦継続）
    async handleBlockCriminal() {
        if (!this.roomId || !this.playerId || this.isGameOver || this.role !== 'victim' || this.isChatBlocked) return;
        try {
            await window.apiService.blockCriminal(this.roomId, this.playerId);
            this.isChatBlocked = true;
            window.playerManager.isBlocked = true;
            window.chatManager.setBlockedState(true);
            this.refreshWaitingSubText();

            if (window.soundManager) window.soundManager.playAlertSound();
            const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
            const toastText = this.isAiMode
                ? (isKids ? 'ブロックしました！あいては ばしょを みうしなったよ' : 'ブロックしました。追跡とチャットが遮断されました')
                : (isKids ? 'ブロックしました！メッセージは とまりました' : 'ブロックしました。以降のチャットは停止されます');
            window.chatManager.showToast(toastText);

            await this.syncGameState();
        } catch (e) {
            alert('ブロック失敗: ' + e.message);
        }
    }

    // チャット即時送信
    async handleInstantChatSend(text) {
        if (!this.roomId || !this.playerId || !text || this.isGameOver || this.isChatBlocked) return;
        try {
            await window.apiService.sendChat(this.roomId, this.playerId, text);
            if (window.soundManager) window.soundManager.playChatSound();
            await this.syncGameState();

            if (this.isAiMode && window.aiCriminal && !this.isGameOver && !this.isChatBlocked) {
                window.aiCriminal.onPlayerChat(text);
            }
        } catch (e) {
            console.error('Instant chat send error:', e);
            if (e.message && e.message.includes('ブロック')) {
                this.isChatBlocked = true;
                window.chatManager.setBlockedState(true);
                this.refreshWaitingSubText();
                window.chatManager.showToast(e.message);
            }
        }
    }
}

window.addEventListener('DOMContentLoaded', () => {
    window.gameManager = new GameManager();
    window.gameManager.init();
});
