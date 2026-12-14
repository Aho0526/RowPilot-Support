/**
 * ルーム管理モジュール (room.js)
 *
 * - タイトル画面、2人対戦選択、ルーム作成・参加、ロビー待機・退出
 * - 1人プレイの即時開始
 */

class RoomManager {
    constructor() {
        this.roomId = null;
        this.isHost = false;
        this.pollTimer = null;
        this.pollInFlight = false;
        this.isStarting = false;
        this.onGameStartCallback = null;
    }

    init(onGameStart) {
        this.onGameStartCallback = onGameStart;
        this.bindEvents();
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

    isInLobbyScreen() {
        const lobbyEl = document.getElementById('screenLobby');
        return !!(this.roomId && lobbyEl && !lobbyEl.classList.contains('hidden'));
    }

    bindEvents() {
        // 1. タイトル画面: 一人でプレイ
        const btnPlaySolo = document.getElementById('btnPlaySolo');
        const modalSoloMapSelect = document.getElementById('modalSoloMapSelect');
        const btnCancelSoloModal = document.getElementById('btnCancelSoloModal');
        const btnConfirmStartSolo = document.getElementById('btnConfirmStartSolo');

        if (btnPlaySolo && modalSoloMapSelect) {
            btnPlaySolo.addEventListener('click', () => {
                modalSoloMapSelect.classList.remove('hidden');
            });
        }
        if (btnCancelSoloModal && modalSoloMapSelect) {
            btnCancelSoloModal.addEventListener('click', () => {
                modalSoloMapSelect.classList.add('hidden');
            });
        }
        if (btnConfirmStartSolo && modalSoloMapSelect) {
            btnConfirmStartSolo.addEventListener('click', () => {
                modalSoloMapSelect.classList.add('hidden');
                const typeEl = document.querySelector('input[name="soloMapType"]:checked');
                const themeEl = document.querySelector('input[name="soloMapTheme"]:checked');
                const mapType = typeEl ? typeEl.value : '3x3';
                const mapTheme = themeEl ? themeEl.value : 'residential';
                this.handleStartSoloAi(mapType, mapTheme);
            });
        }

        // 2. タイトル画面: 2人でプレイ
        const btnPlayPvp = document.getElementById('btnPlayPvp');
        if (btnPlayPvp) {
            btnPlayPvp.addEventListener('click', () => {
                document.getElementById('screenTitle').classList.add('hidden');
                document.getElementById('screenPvpSelect').classList.remove('hidden');
            });
        }

        // 3. 2人対戦画面: タイトルに戻る
        const btnBackToTitle = document.getElementById('btnBackToTitleFromPvp');
        if (btnBackToTitle) {
            btnBackToTitle.addEventListener('click', () => {
                document.getElementById('screenPvpSelect').classList.add('hidden');
                document.getElementById('screenTitle').classList.remove('hidden');
            });
        }

        // 4. ロビー画面: 退出する
        const btnLeaveLobby = document.getElementById('btnLeaveLobby');
        if (btnLeaveLobby) {
            btnLeaveLobby.addEventListener('click', () => this.handleLeaveLobby());
        }

        // タブを閉じる際のロビー退出通知
        window.addEventListener('pagehide', () => {
            if (!this.isInLobbyScreen() || !window.playerManager?.myId) return;
            const roomId = this.roomId;
            const playerId = window.playerManager.myId;
            if (window.apiService.isRemoteMode() && !window.apiService.isAiRoom(roomId)) {
                const payload = JSON.stringify({ roomId, playerId });
                try {
                    fetch(`${window.apiService.serverUrl}/api/room/leave`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: payload,
                        keepalive: true
                    });
                } catch (e) {
                    // ページ離脱時は無視
                }
            } else {
                window.apiService.leaveRoom(roomId, playerId).catch(() => {});
            }
        });

        // 5. ルール説明モーダル
        const btnHowToPlay = document.getElementById('btnHowToPlay');
        const rulesModal = document.getElementById('rulesModal');
        const btnCloseRules = document.getElementById('btnCloseRules');

        if (btnHowToPlay && rulesModal) {
            btnHowToPlay.addEventListener('click', () => {
                rulesModal.classList.remove('hidden');
            });
        }
        if (btnCloseRules && rulesModal) {
            btnCloseRules.addEventListener('click', () => {
                rulesModal.classList.add('hidden');
            });
        }

        // 6. ルーム作成ボタン
        const btnCreateRoom = document.getElementById('btnCreateRoom');
        if (btnCreateRoom) {
            btnCreateRoom.addEventListener('click', () => this.handleCreateRoom());
        }

        // 7. ルーム参加ボタン＆入力欄の自動半角変換
        const joinRoomInput = document.getElementById('joinRoomCode');
        if (joinRoomInput) {
            const formatCode = (el) => {
                const converted = (el.value || '')
                    .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
                    .replace(/[^0-9]/g, '')
                    .slice(0, 4);
                if (el.value !== converted) {
                    el.value = converted;
                }
            };
            joinRoomInput.addEventListener('input', () => formatCode(joinRoomInput));
            joinRoomInput.addEventListener('blur', () => formatCode(joinRoomInput));
            joinRoomInput.addEventListener('compositionend', () => formatCode(joinRoomInput));
        }

        const btnJoinRoom = document.getElementById('btnJoinRoom');
        if (btnJoinRoom) {
            btnJoinRoom.addEventListener('click', () => this.handleJoinRoom());
        }

        // 8. ルームコードコピーボタン
        const btnCopyCode = document.getElementById('btnCopyCode');
        if (btnCopyCode) {
            btnCopyCode.addEventListener('click', async () => {
                const codeEl = document.getElementById('lobbyRoomCode');
                if (!codeEl) return;
                try {
                    await navigator.clipboard.writeText(codeEl.textContent.trim());
                    const lm = window.languageManager;
                    btnCopyCode.textContent = lm && lm.isKidsMode ? 'コピーしたよ！' : 'コピー完了！';
                    setTimeout(() => {
                        btnCopyCode.textContent = lm ? lm.t('lobbyBtnCopy') : 'コードをコピー';
                    }, 2000);
                } catch (e) {
                    console.error('Copy failed:', e);
                }
            });
        }

        // 9. ホストによるゲーム開始ボタン
        const btnHostStart = document.getElementById('btnHostStart');
        if (btnHostStart) {
            btnHostStart.addEventListener('click', () => this.handleHostStart());
        }

        // 10. オンライン/オフライン接続バッジ監視
        const headerOnlineBadge = document.getElementById('headerOnlineBadge');
        const updateConnectionBadge = () => {
            const isNavigatorOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const isOnline = window.apiService.isRemoteMode() && isNavigatorOnline;
            const lm = window.languageManager;
            const onlineText = lm ? lm.t('badgeOnline') : '● オンライン';
            const offlineText = lm ? (lm.t('badgeOffline') || '● オフライン') : '● オフライン';
            const localText = lm ? lm.t('badgeLocal') : '● ローカル';

            if (headerOnlineBadge) {
                if (!isNavigatorOnline) {
                    headerOnlineBadge.textContent = offlineText;
                    headerOnlineBadge.style.color = '#dc2626';
                    headerOnlineBadge.style.background = '#fee2e2';
                } else if (isOnline) {
                    headerOnlineBadge.textContent = onlineText;
                    headerOnlineBadge.style.color = '#16a34a';
                    headerOnlineBadge.style.background = '#dcfce7';
                } else {
                    headerOnlineBadge.textContent = localText;
                    headerOnlineBadge.style.color = '#d97706';
                    headerOnlineBadge.style.background = '#fef3c7';
                }
            }
        };
        window.updateConnectionBadgeUI = updateConnectionBadge;
        updateConnectionBadge();

        window.addEventListener('online', updateConnectionBadge);
        window.addEventListener('offline', updateConnectionBadge);

        window.addEventListener('kidsModeChanged', () => {
            if (!this.isInLobbyScreen()) return;
            const myRoleBadge = document.getElementById('lobbyMyRole');
            const lm = window.languageManager;
            const role = window.playerManager ? window.playerManager.myRole : 'victim';
            if (myRoleBadge && lm) {
                myRoleBadge.textContent = role === 'victim' ? lm.t('roleBadgeVictim') : lm.t('roleBadgeCriminal');
            }
            this.pollLobbyOnce();
        });
    }

    async handleLeaveLobby() {
        const currentRoomId = this.roomId;
        const currentPlayerId = window.playerManager ? window.playerManager.myId : null;
        this.stopLobbyPolling();
        this.roomId = null;
        this.isHost = false;
        this.isStarting = false;

        if (currentRoomId && currentPlayerId) {
            try {
                await window.apiService.leaveRoom(currentRoomId, currentPlayerId);
            } catch (e) {
                console.error('Leave lobby error:', e);
            }
        }

        document.getElementById('screenLobby').classList.add('hidden');
        document.getElementById('screenPvpSelect').classList.remove('hidden');
    }

    // 1人プレイを即時開始
    async handleStartSoloAi(mapType = '3x3', mapTheme = 'residential') {
        const playerName = 'あなた';
        const role = 'victim';
        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
        const perfectTracking = !!(
            window.aiCriminal &&
            typeof window.aiCriminal.isPerfectTrackingActive === 'function' &&
            window.aiCriminal.isPerfectTrackingActive(isKids)
        );

        try {
            const res = await window.apiService.createRoom(playerName, role, mapType, true, mapTheme, { perfectTracking });
            this.roomId = res.roomId;
            this.isHost = true;

            const startNode = res.startNode || 'node_0_3';
            window.playerManager.setMe(res.playerId, playerName, role, startNode);
            window.mapManager.initMapData(mapType, mapTheme);

            if (this.onGameStartCallback) {
                this.onGameStartCallback(this.roomId, res.playerId, role, mapType, true, mapTheme);
            }
        } catch (err) {
            alert('AI対戦の開始に失敗しました: ' + err.message);
        }
    }

    // ルーム作成処理
    async handleCreateRoom() {
        const nameInput = document.getElementById('hostPlayerName');
        const playerName = (nameInput ? nameInput.value.trim() : '') || 'プレイヤー1';

        const roleEl = document.querySelector('input[name="hostRole"]:checked');
        const role = roleEl ? roleEl.value : 'victim';

        const mapTypeEl = document.querySelector('input[name="hostMapType"]:checked');
        const mapType = mapTypeEl ? mapTypeEl.value : '3x3';

        const mapThemeEl = document.querySelector('input[name="hostMapTheme"]:checked');
        const mapTheme = mapThemeEl ? mapThemeEl.value : 'residential';

        const btn = document.getElementById('btnCreateRoom');
        if (btn) btn.disabled = true;

        try {
            const res = await window.apiService.createRoom(playerName, role, mapType, false, mapTheme);
            this.roomId = res.roomId;
            this.isHost = true;
            this.isStarting = false;

            const startNode = res.startNode || (mapType === '5x5'
                ? (role === 'victim' ? 'node_0_5' : 'node_5_0')
                : (mapType === '4x4'
                    ? (role === 'victim' ? 'node_0_4' : 'node_4_0')
                    : (role === 'victim' ? 'node_0_3' : 'node_3_0')));

            window.playerManager.setMe(res.playerId, playerName, role, startNode);
            window.mapManager.initMapData(mapType, mapTheme);

            this.showLobby(res.roomId, role);
            this.startLobbyPolling();
        } catch (err) {
            alert('ルーム作成エラー: ' + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    // ルーム参加処理
    async handleJoinRoom() {
        const roomInput = document.getElementById('joinRoomCode');
        const nameInput = document.getElementById('joinPlayerName');
        const rawCode = roomInput ? roomInput.value : '';
        const roomId = (rawCode || '')
            .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
            .replace(/[^0-9]/g, '')
            .slice(0, 4);
        if (roomInput) roomInput.value = roomId;

        const playerName = (nameInput ? nameInput.value.trim() : '') || 'プレイヤー2';

        if (!roomId || roomId.length !== 4) {
            alert('数字4桁のルームコードを入力してください');
            return;
        }

        const btn = document.getElementById('btnJoinRoom');
        if (btn) btn.disabled = true;

        try {
            const res = await window.apiService.joinRoom(roomId, playerName);
            this.roomId = res.roomId;
            this.isHost = false;
            this.isStarting = false;

            const startNode = res.startNode || (res.role === 'victim' ? 'node_0_3' : 'node_3_0');
            window.playerManager.setMe(res.playerId, playerName, res.role, startNode);
            window.mapManager.initMapData(res.mapType || '3x3', res.mapTheme || 'residential');

            this.showLobby(res.roomId, res.role);
            this.startLobbyPolling();
        } catch (err) {
            alert('ルーム参加エラー: ' + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    // ロビー画面表示
    showLobby(roomId, role) {
        document.getElementById('screenTitle').classList.add('hidden');
        document.getElementById('screenPvpSelect').classList.add('hidden');
        document.getElementById('screenLobby').classList.remove('hidden');

        document.getElementById('lobbyRoomCode').textContent = roomId;
        const myRoleBadge = document.getElementById('lobbyMyRole');
        const lm = window.languageManager;
        myRoleBadge.textContent = role === 'victim'
            ? (lm ? lm.t('roleBadgeVictim') : '逃走側 (被害者)')
            : (lm ? lm.t('roleBadgeCriminal') : '追跡側 (犯罪者)');
        myRoleBadge.className = `role-badge badge-${role}`;

        const hostControls = document.getElementById('lobbyHostControls');
        const guestWaiting = document.getElementById('lobbyGuestWaiting');
        const btnStart = document.getElementById('btnHostStart');
        if (btnStart) btnStart.disabled = true;

        if (this.isHost) {
            if (hostControls) hostControls.classList.remove('hidden');
            if (guestWaiting) guestWaiting.classList.add('hidden');
        } else {
            if (hostControls) hostControls.classList.add('hidden');
            if (guestWaiting) guestWaiting.classList.remove('hidden');
        }
    }

    async pollLobbyOnce() {
        if (!this.roomId || this.pollInFlight) return;
        this.pollInFlight = true;

        try {
            const state = await window.apiService.getGameState(this.roomId, window.playerManager.myId);
            if (!this.roomId) return;

            const players = state.players || [];
            const lm = window.languageManager;
            const isKids = !!(lm && lm.isKidsMode);

            // 自分がサーバーから削除されていた場合
            const me = players.find(p => p.id === window.playerManager.myId);
            if (!me) {
                this.stopLobbyPolling();
                this.roomId = null;
                document.getElementById('screenLobby').classList.add('hidden');
                document.getElementById('screenPvpSelect').classList.remove('hidden');
                alert(isKids ? 'へやが とじられました。' : 'ルームが閉じられました。');
                return;
            }

            const countEl = document.getElementById('lobbyPlayerCount');
            if (countEl) {
                const unit = isKids ? 'にん' : '人';
                countEl.textContent = `${players.length} / 2 ${unit}`;
            }

            const playerListEl = document.getElementById('lobbyPlayerList');
            if (playerListEl) {
                playerListEl.innerHTML = players.map(p => {
                    const roleText = p.role === 'criminal'
                        ? (isKids ? 'おうがわ' : '追跡側')
                        : (isKids ? 'にげるがわ' : '逃走側');
                    const safeName = this.escapeHtml(p.name);
                    return `
                        <div class="lobby-player-item ${p.isSelf ? 'is-me' : ''}">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <span>${safeName} ${p.isSelf ? '<small style="color:var(--text-muted);">(あなた)</small>' : ''}</span>
                            </div>
                            <span class="role-badge badge-${p.role}">${roleText}</span>
                        </div>
                    `;
                }).join('');
            }

            if (this.isHost) {
                const btnStart = document.getElementById('btnHostStart');
                const oppDisconnected = state.opponentStatus?.isDisconnected === true;
                const canStart = players.length >= 2 && !oppDisconnected && !this.isStarting;
                if (btnStart) {
                    btnStart.disabled = !canStart;
                    if (players.length >= 2 && !oppDisconnected) {
                        btnStart.textContent = isKids ? 'ゲームを はじめる！' : 'ゲームを開始する！';
                        btnStart.classList.add('btn-primary');
                    } else if (players.length >= 2 && oppDisconnected) {
                        btnStart.textContent = isKids ? 'あいての つうしんが きれました…' : '相手の接続確認中…';
                        btnStart.classList.remove('btn-primary');
                    } else {
                        btnStart.textContent = isKids ? 'ともだちが くるのを まっています…' : '友達の参加を待っています…';
                        btnStart.classList.remove('btn-primary');
                    }
                }
            } else {
                const guestWaiting = document.getElementById('lobbyGuestWaiting');
                if (guestWaiting) {
                    const p = guestWaiting.querySelector('p');
                    if (p) {
                        if (state.opponentStatus?.isDisconnected) {
                            p.textContent = isKids
                                ? 'リーダーの つうしんが とまっています…'
                                : 'ホストの応答を確認しています…';
                        } else {
                            p.textContent = lm ? lm.t('lobbyGuestWaitNotice') : 'ホストがゲームを開始するのを待っています…';
                        }
                    }
                }
            }

            if (state.room && state.room.status === 'playing') {
                const startedRoomId = this.roomId;
                this.stopLobbyPolling();
                this.isStarting = false;
                if (this.onGameStartCallback) {
                    this.onGameStartCallback(
                        startedRoomId,
                        window.playerManager.myId,
                        me.role || 'victim',
                        state.room.mapType,
                        false,
                        state.room.mapTheme || 'residential'
                    );
                }
            }
        } catch (e) {
            console.error('Lobby poll error:', e);
            if (e.message && e.message.includes('ルームが存在しません')) {
                const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
                this.stopLobbyPolling();
                this.roomId = null;
                document.getElementById('screenLobby').classList.add('hidden');
                document.getElementById('screenPvpSelect').classList.remove('hidden');
                alert(isKids ? 'リーダーが へやを とじました。' : 'ホストが退出したためルームが閉じられました。');
            }
        } finally {
            this.pollInFlight = false;
        }
    }

    startLobbyPolling() {
        this.stopLobbyPolling();
        window.apiService.setLocalUpdateCallback(() => {
            if (this.isInLobbyScreen()) {
                this.pollLobbyOnce();
            }
        });
        this.pollLobbyOnce();
        this.pollTimer = setInterval(() => {
            this.pollLobbyOnce();
        }, 800);
    }

    stopLobbyPolling() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    async handleHostStart() {
        if (this.isStarting || !this.roomId) return;
        this.isStarting = true;
        const btnStart = document.getElementById('btnHostStart');
        if (btnStart) btnStart.disabled = true;

        try {
            await window.apiService.startGame(this.roomId, window.playerManager.myId);
            await this.pollLobbyOnce();
        } catch (e) {
            this.isStarting = false;
            if (btnStart) btnStart.disabled = false;
            alert('ゲーム開始失敗: ' + e.message);
        }
    }
}

// グローバルインスタンス
window.roomManager = new RoomManager();
