/**
 * チャット管理モジュール (chat.js) - Instagram DM風スマートフォンUI対応
 */

class ChatManager {
    constructor() {
        this.messages = [];
        this.container = null;
        this.onBlockCriminal = null;
        this.onSendChat = null;
        this.lastSeenMessageCount = 0;
        this._renderedHash = null;

        this.opponentName = '対戦相手';
        this.opponentHandle = '@opponent';
        this.opponentAvatarUrl = '';
        this.toastTimer = null;
        this.toastHideTimer = null;
        this.clockTimer = null;
        this.sessionStartTimestamp = Date.now();

        this.canBlock = true;
        this.isChatBlocked = false;
        this.isReplayMode = false;
        this.onReplayMessageClick = null;
        this.lastMyId = null;
        this.lastMyRole = null;

        this.chipContext = {
            role: 'victim',
            mapType: '3x3',
            mapTheme: 'residential',
            currentTurn: 1,
            currentNode: null,
            goalNode: null,
            lastOpponentMessage: ''
        };
        this._renderedChipsHash = null;
    }

    init(containerEl, onBlockCriminal, onSendChat) {
        this.container = containerEl || document.getElementById('chatMessagesList');
        this.onBlockCriminal = onBlockCriminal;
        this.onSendChat = onSendChat;

        this.bindInstagramNavigation();
        this.bindChatInputEvents();
        this.bindQuickChips();
        this.bindDummyActions();
        this.startPhoneClock();
        this.refreshQuickChips();
    }

    formatClockTime(date = new Date()) {
        const hh = String(date.getHours()).padStart(2, '0');
        const mm = String(date.getMinutes()).padStart(2, '0');
        return `${hh}:${mm}`;
    }

    formatDateSeparator(timestamp) {
        const d = timestamp ? new Date(timestamp) : new Date();
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
    }

    startPhoneClock() {
        const updateClock = () => {
            const clockEl = document.getElementById('phoneClockTime');
            if (clockEl) {
                clockEl.textContent = this.formatClockTime(new Date());
            }
        };
        updateClock();
        if (this.clockTimer) clearInterval(this.clockTimer);
        this.clockTimer = setInterval(updateClock, 15000);
    }

    setSessionStartTime(timestamp) {
        this.sessionStartTimestamp = timestamp || Date.now();
        this._renderedHash = null;
    }

    // 2戦目開始時やタイトル復帰時の完全リセット
    reset() {
        this.messages = [];
        this.lastSeenMessageCount = 0;
        this._renderedHash = null;
        this.isChatBlocked = false;
        this.isReplayMode = false;
        this.onReplayMessageClick = null;
        this.canBlock = true;
        this.lastMyId = null;
        this.lastMyRole = null;
        this.sessionStartTimestamp = Date.now();
        this._renderedChipsHash = null;
        this.chipContext = {
            role: 'victim',
            mapType: '3x3',
            mapTheme: 'residential',
            currentTurn: 1,
            currentNode: null,
            goalNode: null,
            lastOpponentMessage: ''
        };

        this.showChatView();

        const inputField = document.getElementById('instaInputText');
        const btnSend = document.getElementById('btnSendInstaChat');
        const extraIcons = document.getElementById('instaInputIcons');
        if (inputField) inputField.value = '';
        if (btnSend) btnSend.classList.add('hidden');
        if (extraIcons) extraIcons.classList.remove('hidden');

        this.updateInteractiveState();
        if (this.container) {
            this.container.innerHTML = '';
        }
    }

    showChatView() {
        const chatView = document.getElementById('instaChatView');
        const detailsView = document.getElementById('instaDetailsView');
        const optionsMenu = document.getElementById('instaOptionsMenu');
        const sheetBackdrop = document.getElementById('instaBlockSheetBackdrop');
        if (detailsView) detailsView.classList.add('hidden');
        if (optionsMenu) optionsMenu.classList.add('hidden');
        if (sheetBackdrop) sheetBackdrop.classList.add('hidden');
        if (chatView) chatView.classList.remove('hidden');
    }

    setRolePermissions(role) {
        this.canBlock = role === 'victim';
        this.updateInteractiveState();
    }

    setBlockedState(isBlocked) {
        const next = !!isBlocked;
        if (this.isChatBlocked === next) return;
        this.isChatBlocked = next;
        this.updateInteractiveState();
    }

    setReplayMode(isReplay, onMessageClick = null) {
        this.isReplayMode = !!isReplay;
        this.onReplayMessageClick = typeof onMessageClick === 'function' ? onMessageClick : null;
        this._renderedHash = null;
        if (this.isReplayMode) {
            this.showChatView();
        }
        this.updateInteractiveState();
    }

    refreshTexts() {
        this.updateInteractiveState();
        this.refreshQuickChips(true);
        if (this.messages.length === 0) {
            this._renderedHash = null;
            this.updateMessages([], this.lastMyId, this.lastMyRole, this.isReplayMode);
        }
    }

    updateInteractiveState() {
        const lm = window.languageManager;
        const inputDisabled = this.isChatBlocked || this.isReplayMode;

        const inputField = document.getElementById('instaInputText');
        const btnSend = document.getElementById('btnSendInstaChat');
        const extraIcons = document.getElementById('instaInputIcons');

        if (inputField) {
            inputField.disabled = inputDisabled;
            if (this.isReplayMode) {
                inputField.placeholder = lm ? lm.t('chatReplayPlaceholder') : 'リプレイ再生中は送信できません';
            } else if (this.isChatBlocked) {
                inputField.placeholder = lm ? lm.t('chatBlockedPlaceholder') : 'ブロック済みのため送信できません';
            } else {
                inputField.placeholder = lm ? lm.t('chatPlaceholder') : 'メッセージを入力...';
            }
            if (inputDisabled && inputField.value) {
                inputField.value = '';
            }
        }

        if (inputDisabled) {
            if (btnSend) btnSend.classList.add('hidden');
            if (extraIcons) extraIcons.classList.remove('hidden');
        }

        document.querySelectorAll('.insta-chip-btn').forEach(btn => {
            btn.disabled = inputDisabled;
        });

        const btnTriggerBlock = document.getElementById('btnTriggerBlockModal');
        if (btnTriggerBlock) {
            if (!this.canBlock) {
                btnTriggerBlock.classList.add('hidden');
            } else {
                btnTriggerBlock.classList.remove('hidden');
                const labelEl = btnTriggerBlock.querySelector('[data-i18n="instaOptBlock"], .block-opt-label');
                const blockedOrReplay = this.isChatBlocked || this.isReplayMode;
                btnTriggerBlock.classList.toggle('is-disabled', blockedOrReplay);
                if (labelEl) {
                    labelEl.textContent = this.isChatBlocked
                        ? (lm ? lm.t('instaOptBlocked') : 'ブロック済み')
                        : (lm ? lm.t('instaOptBlock') : 'ブロック');
                }
            }
        }
    }

    // =========================================================================
    // 1. Instagram 画面遷移＆ブロックモーダル制御
    // =========================================================================
    bindInstagramNavigation() {
        const chatView = document.getElementById('instaChatView');
        const detailsView = document.getElementById('instaDetailsView');
        const btnOpenDetails = document.getElementById('btnOpenInstaDetails');
        const btnBackToChat = document.getElementById('btnBackToChatFromDetails');

        const btnOpenOptions = document.getElementById('btnOpenOptionsMenu');
        const optionsMenu = document.getElementById('instaOptionsMenu');

        const btnTriggerBlock = document.getElementById('btnTriggerBlockModal');
        const sheetBackdrop = document.getElementById('instaBlockSheetBackdrop');
        const btnCancelBlock = document.getElementById('btnCancelInstaBlock');
        const btnConfirmBlock = document.getElementById('btnConfirmInstaBlock');
        const btnConfirmBlockReport = document.getElementById('btnConfirmInstaBlockReport');

        if (btnOpenDetails && chatView && detailsView) {
            btnOpenDetails.addEventListener('click', () => {
                if (this.isReplayMode) return;
                chatView.classList.add('hidden');
                detailsView.classList.remove('hidden');
                if (optionsMenu) optionsMenu.classList.add('hidden');
            });
        }

        if (btnBackToChat && chatView && detailsView) {
            btnBackToChat.addEventListener('click', () => {
                detailsView.classList.add('hidden');
                chatView.classList.remove('hidden');
                if (optionsMenu) optionsMenu.classList.add('hidden');
            });
        }

        if (btnOpenOptions && optionsMenu) {
            btnOpenOptions.addEventListener('click', (e) => {
                e.stopPropagation();
                optionsMenu.classList.toggle('hidden');
            });

            document.addEventListener('click', (e) => {
                if (!btnOpenOptions.contains(e.target) && !optionsMenu.contains(e.target)) {
                    optionsMenu.classList.add('hidden');
                }
            });
        }

        if (btnTriggerBlock && sheetBackdrop) {
            btnTriggerBlock.addEventListener('click', (e) => {
                e.stopPropagation();
                if (!this.canBlock || this.isReplayMode) return;
                if (this.isChatBlocked) {
                    if (optionsMenu) optionsMenu.classList.add('hidden');
                    const lm = window.languageManager;
                    this.showToast(lm ? lm.t('instaOptBlocked') : 'ブロック済み');
                    return;
                }
                if (optionsMenu) optionsMenu.classList.add('hidden');
                sheetBackdrop.classList.remove('hidden');
            });
        }

        if (btnCancelBlock && sheetBackdrop) {
            btnCancelBlock.addEventListener('click', () => {
                sheetBackdrop.classList.add('hidden');
            });
        }

        if (sheetBackdrop) {
            sheetBackdrop.addEventListener('click', (e) => {
                if (e.target === sheetBackdrop) {
                    sheetBackdrop.classList.add('hidden');
                }
            });
        }

        const handleExecuteBlock = () => {
            if (sheetBackdrop) sheetBackdrop.classList.add('hidden');
            if (detailsView) detailsView.classList.add('hidden');
            if (chatView) chatView.classList.remove('hidden');

            if (!this.canBlock || this.isChatBlocked || this.isReplayMode) return;
            if (this.onBlockCriminal) {
                this.onBlockCriminal();
            }
        };

        if (btnConfirmBlock) {
            btnConfirmBlock.addEventListener('click', handleExecuteBlock);
        }
        if (btnConfirmBlockReport) {
            btnConfirmBlockReport.addEventListener('click', handleExecuteBlock);
        }
    }

    // =========================================================================
    // 2. チャット即時入力＆送信制御
    // =========================================================================
    bindChatInputEvents() {
        const inputField = document.getElementById('instaInputText');
        const btnSend = document.getElementById('btnSendInstaChat');
        const extraIcons = document.getElementById('instaInputIcons');

        if (!inputField) return;

        let isComposing = false;
        let isSending = false;

        inputField.addEventListener('compositionstart', () => {
            isComposing = true;
        });
        inputField.addEventListener('compositionend', () => {
            isComposing = false;
        });

        const updateInputState = () => {
            const hasText = !this.isChatBlocked && !this.isReplayMode && inputField.value.trim().length > 0;
            if (btnSend) {
                btnSend.classList.toggle('hidden', !hasText);
            }
            if (extraIcons) {
                extraIcons.classList.toggle('hidden', hasText);
            }
        };

        inputField.addEventListener('input', updateInputState);

        const submitChat = () => {
            if (isSending || this.isChatBlocked || this.isReplayMode) return;

            const text = inputField.value.trim();
            if (!text) return;

            isSending = true;
            inputField.value = '';
            updateInputState();

            try {
                if (this.onSendChat) {
                    this.onSendChat(text);
                }
            } catch (err) {
                console.error('Chat send error:', err);
            } finally {
                setTimeout(() => {
                    isSending = false;
                    if (inputField.value && (this.isChatBlocked || this.isReplayMode)) {
                        inputField.value = '';
                        updateInputState();
                    }
                }, 50);
            }

            if (!this.isChatBlocked && !this.isReplayMode) {
                inputField.focus();
            }
        };

        inputField.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                if (e.isComposing || isComposing || e.keyCode === 229) {
                    return;
                }
                e.preventDefault();
                submitChat();
            }
        });

        if (btnSend) {
            btnSend.addEventListener('click', (e) => {
                e.preventDefault();
                submitChat();
            });
        }
    }

    // =========================================================================
    // 3. 状況に応じたクイック定型文チップ
    // =========================================================================
    bindQuickChips() {
        const container = document.getElementById('instaQuickChips');
        if (!container) return;

        container.addEventListener('click', (e) => {
            const btn = e.target.closest('.insta-chip-btn');
            if (!btn || this.isChatBlocked || this.isReplayMode) return;

            const text = btn.getAttribute('data-text');
            const inputField = document.getElementById('instaInputText');
            const btnSend = document.getElementById('btnSendInstaChat');
            const extraIcons = document.getElementById('instaInputIcons');
            if (inputField && text) {
                inputField.value = text;
                inputField.focus();
                if (btnSend) btnSend.classList.remove('hidden');
                if (extraIcons) extraIcons.classList.add('hidden');
            }
        });
    }

    getMapLandmarks(mapType, mapTheme, isKids) {
        const isNight = mapTheme === 'night_town' || mapTheme === 'night';
        if (isNight) {
            if (mapType === '5x5') {
                return isKids
                    ? ['コンビニ', 'ふんすいこうえん', 'タワー', 'かわのはし', 'グラウンド', 'モール']
                    : ['コンビニ', '噴水公園', '中央タワー', '川の橋', '競技場', 'モール'];
            }
            if (mapType === '4x4') {
                return isKids
                    ? ['コンビニ', 'ふんすいこうえん', 'かわのはし', 'こうじげんば', 'ゲームセンター', 'ホテル']
                    : ['コンビニ', '噴水公園', '川の橋', '工事現場', 'ゲーム街', 'ホテル'];
            }
            return isKids
                ? ['コンビニ', 'ふんすいこうえん', 'おおきいビル', 'かわのはし', 'こうじげんば', 'おおきないえ']
                : ['コンビニ', '噴水公園', '中央のビル', '川の橋', '工事現場', '和風屋敷'];
        }

        if (mapType === '5x5') {
            return isKids
                ? ['コンビニ', 'こうえん', 'がっこう', 'かわのはし', 'カフェ', 'いけ']
                : ['コンビニ', '公園', '学校', '川の橋', 'カフェ', 'アヒルの池'];
        }
        if (mapType === '4x4') {
            return isKids
                ? ['コンビニ', 'こうえん', 'がっこう', 'かわのはし', 'いけ', 'はたけ']
                : ['コンビニ', '公園', '学校', '川の橋', 'アヒルの池', '畑'];
        }
        return isKids
            ? ['コンビニ', 'こうえん', 'がっこう', 'かわのはし', 'はたけ', 'ひろば']
            : ['コンビニ', '公園', '学校', '川の橋', '畑', '芝生広場'];
    }

    isAdjacentToBlockedRoad(nodeId) {
        if (!nodeId || !window.mapManager || !Array.isArray(window.mapManager.edges)) return false;
        return window.mapManager.edges.some(edge => edge.isBlocked && (edge.u === nodeId || edge.v === nodeId));
    }

    buildContextualChips(ctx, isKids) {
        const role = ctx.role === 'criminal' ? 'criminal' : 'victim';
        const mapType = ctx.mapType || '3x3';
        const mapTheme = ctx.mapTheme || 'residential';
        const turn = Math.max(1, ctx.currentTurn || 1);
        const lastOpp = (ctx.lastOpponentMessage || '').trim();

        const landmarks = this.getMapLandmarks(mapType, mapTheme, isKids);
        const lm1 = landmarks[(turn - 1) % landmarks.length];
        const lm2 = landmarks[(turn + 1) % landmarks.length];
        const lm3 = landmarks[(turn + 3) % landmarks.length];

        const nearBlocked = this.isAdjacentToBlockedRoad(ctx.currentNode);
        const goalDist = (ctx.currentNode && ctx.goalNode && window.mapManager)
            ? window.mapManager.getDistance(ctx.currentNode, ctx.goalNode)
            : Infinity;

        const candidates = [];
        const add = (text) => {
            if (text && !candidates.includes(text)) candidates.push(text);
        };

        // 1. 相手の直前メッセージに応じた返答候補を最優先
        if (lastOpp) {
            const askedLocation = /どこ|いま|場所|ばしょ|写真|しゃしん|\?|？/.test(lastOpp);
            const invitedMeet = /合流|会|あえ|助け|たすけ|安心|あんしん|待って|まって/.test(lastOpp);
            const mentionedPlace = /コンビニ|公園|こうえん|学校|がっこう|橋|はし|ビル|タワー|ホテル|工事|こうじ|広場|ひろば|近く|ちかく/.test(lastOpp);

            if (role === 'victim') {
                if (askedLocation) {
                    add(isKids ? `いま ${lm1}の ちかくに いるよ` : `今${lm1}の近くにいるよ`);
                    add(isKids ? 'なんで ばしょを きくの？' : 'なんで居場所を聞くの？');
                }
                if (invitedMeet) {
                    add(isKids ? 'しらないひととは あえないよ' : '知らない人とは会えないよ');
                    add(isKids ? 'そっちには いかないよ' : 'そっちには行かないよ');
                }
                if (mentionedPlace) {
                    add(isKids ? 'ほんとう？ちがう ばしょに いるきがする' : '本当？別の場所にいる気がする');
                    add(isKids ? `ぼくは ${lm2}を とおりすぎたところ` : `${lm2}を通り過ぎたところだよ`);
                }
            } else {
                if (askedLocation) {
                    add(isKids ? `いま ${lm1}の あたりに いるよ` : `今${lm1}のあたりにいるよ`);
                    add(isKids ? `${lm2}から そっちへ むかってるよ` : `${lm2}からそっちへ向かってるよ`);
                }
                if (mentionedPlace) {
                    add(isKids ? `ちょうど ${lm1}の ちかくに いるよ！` : `ちょうど${lm1}の近くにいるよ！`);
                    add(isKids ? 'そのまま そこで まっててね' : 'そのままそこで待っててね');
                }
                if (/行かない|いかない|会えない|あえない|怖い|こわい/.test(lastOpp)) {
                    add(isKids ? 'あやしいひとじゃ ないから あんしんして' : '怪しい者じゃないから安心して');
                }
            }
        }

        // 2. マップ状況（通行止め・ゴール距離）に応じた候補
        if (nearBlocked) {
            add(isKids ? 'つうこうどめで とおまわり してるよ' : '通行止めで遠回りしてるよ');
        }
        if (role === 'victim' && goalDist <= 2) {
            add(isKids ? 'もうすぐ ゴールに つきそう！' : 'もうすぐ安全地帯に着きそう！');
            add(isKids ? `まだ ${lm3}の ちかくで まよってるよ` : `まだ${lm3}の近くで迷ってるよ`);
        }

        // 3. 役職・ターン段階に応じた基本の心理戦候補
        if (role === 'victim') {
            if (turn <= 2) {
                add(isKids ? 'いま どこに いるの？' : '今どこにいるの？');
                add(isKids ? 'そっちには いってないよ' : 'そっちには向かってないよ');
                add(isKids ? `${lm1}の ちかくを あるいてるよ` : `${lm1}の近くを歩いてるよ`);
                add(isKids ? `${lm2}の ほうへ にげたよ` : `${lm2}の方へ移動したよ`);
                add(isKids ? 'ついてこないでね' : 'ついてこないでね');
            } else {
                add(isKids ? `${lm1}の まえを とおりすぎたよ` : `${lm1}の前を通り過ぎたところ`);
                add(isKids ? 'いま どのへんに いるの？' : '今どのへんにいるの？');
                add(isKids ? `これから ${lm2}の ほうへ いくよ` : `これから${lm2}の方へ向かうよ`);
                add(isKids ? 'ぜんぜん ちがう ほうこうに いるよ' : '全然ちがう方向にいるよ');
                add(isKids ? 'つうこうどめで みちを かえたよ' : '通行止めで道を変えたよ');
            }
        } else {
            if (turn <= 2) {
                add(isKids ? 'いま どこに いるの？' : '今どこにいるの？');
                add(isKids ? `${lm1}の ちかくで まってるよ` : `${lm1}の近くで待ってるよ`);
                add(isKids ? 'あやしいひとじゃ ないから あんしんして' : '怪しい者じゃないから安心して');
                add(isKids ? `ぜんぜん べつの ${lm2}の ほうに 来ちゃった` : `全然ちがう${lm2}の方に来ちゃった`);
                add(isKids ? 'まわりに なにが みえる？' : '周りに何が見える？');
            } else {
                add(isKids ? `${lm1}の ちかくを とおったよ。きみは？` : `${lm1}の近くを通ったよ。君はどこ？`);
                add(isKids ? 'すぐ ちかくに いるきがするな' : 'すぐ近くにいる気がするな');
                add(isKids ? `${lm2}で ごうりゅう しようよ` : `${lm2}の前で合流しようよ`);
                add(isKids ? 'だいじょうぶ？たすけに いくよ' : '大丈夫？助けに行くよ');
                add(isKids ? 'つうこうどめで まわりみち してるよ' : '通行止めで回り道してるよ');
            }
        }

        return candidates.slice(0, 5);
    }

    updateContextualChips(nextContext) {
        this.chipContext = { ...this.chipContext, ...nextContext };
        this.refreshQuickChips(false);
    }

    refreshQuickChips(force = false) {
        const container = document.getElementById('instaQuickChips');
        if (!container) return;

        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
        const chips = this.buildContextualChips(this.chipContext, isKids);
        const disabled = this.isChatBlocked || this.isReplayMode;
        const hash = JSON.stringify({ chips, disabled });

        if (!force && this._renderedChipsHash === hash) {
            return;
        }
        this._renderedChipsHash = hash;

        container.innerHTML = '';
        chips.forEach(text => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'insta-chip-btn';
            btn.setAttribute('data-text', text);
            btn.textContent = `「${text}」`;
            btn.disabled = disabled;
            container.appendChild(btn);
        });
    }

    // =========================================================================
    // 3.5. ダミーアクションタップ時のトースト
    // =========================================================================
    bindDummyActions() {
        const dummyElements = document.querySelectorAll('.insta-dummy-action');
        dummyElements.forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const optionsMenu = document.getElementById('instaOptionsMenu');
                if (optionsMenu) optionsMenu.classList.add('hidden');

                const lm = window.languageManager;
                const toastMsg = lm ? lm.t('blockToast') : 'この機能は現在利用できません';
                this.showToast(toastMsg);
            });
        });
    }

    showToast(message) {
        const toast = document.getElementById('instaToast');
        if (!toast) return;

        const lm = window.languageManager;
        const msg = message || (lm ? lm.t('blockToast') : 'この機能は現在利用できません');
        toast.textContent = msg;
        toast.classList.remove('hidden');

        void toast.offsetWidth;
        toast.classList.add('is-visible');

        if (this.toastTimer) clearTimeout(this.toastTimer);
        if (this.toastHideTimer) clearTimeout(this.toastHideTimer);

        this.toastTimer = setTimeout(() => {
            toast.classList.remove('is-visible');
            this.toastHideTimer = setTimeout(() => {
                toast.classList.add('hidden');
            }, 200);
        }, 1800);
    }

    // =========================================================================
    // 4. 相手プロフィールの表示更新
    // =========================================================================
    setOpponentProfile(name, handle, avatarUrl) {
        const nextName = (name && String(name).trim()) ? String(name).trim() : '対戦相手';
        const nextHandle = (handle && String(handle).trim()) ? String(handle).trim() : '@opponent';

        if (this.opponentName !== nextName) {
            this.opponentName = nextName;
            const opponentNameEl = document.getElementById('chatOpponentName');
            const detailsNameEl = document.getElementById('detailsOpponentName');
            const sheetHandleEl = document.getElementById('sheetBlockHandle');
            if (opponentNameEl) opponentNameEl.textContent = this.opponentName;
            if (detailsNameEl) detailsNameEl.textContent = this.opponentName;
            if (sheetHandleEl) sheetHandleEl.textContent = this.opponentName;
        }

        if (this.opponentHandle !== nextHandle) {
            this.opponentHandle = nextHandle;
            const opponentHandleEl = document.getElementById('chatOpponentHandle');
            const detailsHandleEl = document.getElementById('detailsOpponentHandle');
            if (opponentHandleEl) opponentHandleEl.textContent = this.opponentHandle;
            if (detailsHandleEl) detailsHandleEl.textContent = this.opponentHandle;
        }

        if (avatarUrl && this.opponentAvatarUrl !== avatarUrl) {
            this.opponentAvatarUrl = avatarUrl;
            document.querySelectorAll('.insta-avatar-img, .insta-avatar-large-img, .sheet-avatar-img').forEach(img => {
                img.src = avatarUrl;
            });
        }
    }

    // =========================================================================
    // 5. メッセージ表示更新
    // =========================================================================
    updateMessages(messageList, myId, myRole, isReplay = false, activeMessageKey = null, visibleKeysSet = null) {
        if (!this.container) return;

        this.lastMyId = myId;
        this.lastMyRole = myRole;

        const IGNORED_PHRASES = ['どこへ逃げるべきか', 'どこへ にげようかな', 'どこに潜んでいるんだ', 'どこに いるのかな'];
        const validMessages = (messageList || []).filter(msg => {
            const c = msg.content || '';
            return !IGNORED_PHRASES.some(phrase => c.includes(phrase));
        });

        this.messages = validMessages;

        if (this.messages.length > this.lastSeenMessageCount) {
            if (!isReplay && this.lastSeenMessageCount > 0 && window.soundManager) {
                window.soundManager.playChatSound();
            }
            this.lastSeenMessageCount = this.messages.length;
        } else if (this.messages.length < this.lastSeenMessageCount) {
            this.lastSeenMessageCount = this.messages.length;
        }

        const isKids = !!(window.languageManager && window.languageManager.isKidsMode);
        const visibleTag = visibleKeysSet ? Array.from(visibleKeysSet).join('|') : 'ALL';
        const currentHash = JSON.stringify({
            isReplay,
            isKids,
            myId: myId || '',
            activeMessageKey: activeMessageKey || '',
            visibleTag,
            items: this.messages.map(m => `${m.id || m.timestamp}_${m.turn || 0}_${m.content}`),
        });
        if (this._renderedHash === currentHash) {
            return;
        }
        this._renderedHash = currentHash;

        this.container.innerHTML = '';

        const dateSep = document.createElement('div');
        dateSep.className = 'insta-date-separator';
        dateSep.textContent = this.formatDateSeparator(this.sessionStartTimestamp);
        this.container.appendChild(dateSep);

        if (this.messages.length === 0) {
            const emptyTip = document.createElement('div');
            emptyTip.style.textAlign = 'center';
            emptyTip.style.padding = '30px 10px';
            emptyTip.style.color = '#71717a';
            emptyTip.style.fontSize = '0.82rem';
            if (isReplay) {
                emptyTip.innerHTML = isKids
                    ? `このゲームでは メッセージの やりとりは ありませんでした。`
                    : `この対戦ではメッセージの送受信はありませんでした。`;
            } else {
                emptyTip.innerHTML = isKids
                    ? `メッセージを いれるか、すすむ ばしょを えらんで あいてと たたかおう！`
                    : `メッセージを入力して送信するか、交差点を進めて相手と心理戦を繰り広げましょう。`;
            }
            this.container.appendChild(emptyTip);
            return;
        }

        let lastTurn = 0;
        let activeItemEl = null;

        this.messages.forEach(msg => {
            const isMe = msg.player_id === myId;
            const isSystem = msg.role === 'system' || msg.player_id === 'system';

            if (msg.turn && msg.turn !== lastTurn) {
                lastTurn = msg.turn;
                const turnSep = document.createElement('div');
                turnSep.className = 'insta-date-separator';
                turnSep.textContent = isKids ? `だい ${msg.turn} ターン` : `第 ${msg.turn} ターン`;
                this.container.appendChild(turnSep);
            }

            const item = document.createElement('div');
            const msgKey = `${msg.id || ''}_${msg.timestamp || 0}_${msg.content || ''}`;

            if (isSystem) {
                item.className = 'chat-message system-message';
                item.innerHTML = `
                    <div class="system-bubble">
                        <span>${this.escapeHtml(msg.content)}</span>
                    </div>
                `;
            } else {
                item.className = `chat-message ${isMe ? 'msg-outgoing' : 'msg-incoming'}`;

                if (isMe) {
                    item.innerHTML = `
                        <div class="msg-content-wrapper">
                            <div class="msg-bubble">${this.escapeHtml(msg.content)}</div>
                        </div>
                    `;
                } else {
                    item.innerHTML = `
                        <div class="msg-avatar">
                            <img src="${this.escapeHtml(this.opponentAvatarUrl || 'pic/joho-ranger.png')}" alt="アバター" class="insta-avatar-img">
                        </div>
                        <div class="msg-content-wrapper">
                            <div class="msg-bubble">${this.escapeHtml(msg.content)}</div>
                        </div>
                    `;
                }
            }

            if (isReplay) {
                if (visibleKeysSet && !visibleKeysSet.has(msgKey)) {
                    item.classList.add('is-replay-future');
                }
                if (this.onReplayMessageClick) {
                    item.classList.add('is-replay-clickable');
                    item.title = isKids ? 'おすと このときの ばしょへ いどうするよ' : 'クリックでこの発言時の位置へジャンプ';
                    if (activeMessageKey && activeMessageKey === msgKey) {
                        item.classList.add('is-replay-active');
                        activeItemEl = item;
                    }
                    item.addEventListener('click', () => {
                        if (this.onReplayMessageClick) {
                            this.onReplayMessageClick(msg);
                        }
                    });
                }
            }

            this.container.appendChild(item);
        });

        if (isReplay) {
            if (activeItemEl) {
                activeItemEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        } else {
            this.container.scrollTop = this.container.scrollHeight;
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
}

// グローバルインスタンス
window.chatManager = new ChatManager();
