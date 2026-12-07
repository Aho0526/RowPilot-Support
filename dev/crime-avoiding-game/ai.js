/**
 * AI犯罪者ロジック (ai.js) - ターン制対応
 *
 * 被害者の行動提出を受けて、AIが移動先と心理戦チャットを決定して提出します。
 * ブロック実行後はゲームを継続したまま被害者の位置を見失い、チャットも停止します。
 */

class AiCriminal {
    constructor() {
        this.roomId = null;
        this.aiId = null;
        this.active = false;
        this.checkTimer = null;
        this.thinkTimer = null;
        this.replyTimers = new Set();
        this.isThinking = false;

        this.residentialDeceptiveChats = [
            'いま北の公園のあたりにいるよ。そっちは安全？',
            '全然別の方向に来ちゃったみたい。どこにいるの？',
            '怪しい者じゃないから安心して！助けに行くよ。',
            'コンビニの前で待ってるね。合流しよう！',
            '川の橋を渡ったところだよ。君はどこ？',
            '大丈夫？近くに危ない人がいるらしいから気をつけて。',
            '学校の近くを歩いてるよ。そっちは大丈夫？'
        ];

        this.nightDeceptiveChats = [
            'いま噴水公園のあたりにいるよ。そっちは安全？',
            '全然別の方向に来ちゃったみたい。どこにいるの？',
            '怪しい者じゃないから安心して！助けに行くよ。',
            'コンビニの前で待ってるね。合流しよう！',
            '川の橋を渡ったところだよ。君はどこ？',
            '大丈夫？暗い道が多いから気をつけてね。',
            '工事現場の近くで回り道してるよ。君はどこ？'
        ];

        this.chasingChats = [
            '足音が聞こえる気がするな…',
            'そっちに向かってるよ、すぐ着くからね。',
            'もう逃げられないよ。',
            'すぐそばまで来てるはずなんだけどな。'
        ];

        this.kidsResidentialDeceptiveChats = [
            'いま きたの こうえんの ちかくに いるよ。そっちは だいじょうぶ？',
            'ぜんぜん ちがう ほうこうに きちゃった。どこに いるの？',
            'あやしいひとじゃ ないから あんしんして！たすけに いくよ。',
            'コンビニの まえで まってるね。いっしょに いこう！',
            'かわの はしを わたったよ。きみは どこ？',
            'だいじょうぶ？ちかくに こわいひとが いるらしいから きをつけてね。',
            'がっこうの ちかくを あるいてるよ。そっちは だいじょうぶ？'
        ];

        this.kidsNightDeceptiveChats = [
            'いま ふんすいこうえんの ちかくに いるよ。そっちは だいじょうぶ？',
            'ぜんぜん ちがう ほうこうに きちゃった。どこに いるの？',
            'あやしいひとじゃ ないから あんしんして！たすけに いくよ。',
            'コンビニの まえで まってるね。いっしょに いこう！',
            'かわの はしを わたったよ。きみは どこ？',
            'だいじょうぶ？くらい みちが おおいから きをつけてね。',
            'こうじげんばの ちかくで まわりみち してるよ。きみは どこ？'
        ];

        this.kidsChasingChats = [
            'あしおとが きこえる きがするな…',
            'そっちに むかってるよ。すぐ つくからね。',
            'もう にげられないよ。',
            'すぐ ちかくに きてるはずなんだけどな。'
        ];
    }

    start(roomId) {
        this.stop();
        this.roomId = roomId;
        this.aiId = window.apiService ? window.apiService.getAiPlayerId(roomId) : `ai_${roomId}`;
        this.active = true;
        this.isThinking = false;

        this.checkTimer = setInterval(() => {
            this.checkTurnReady();
        }, 600);
    }

    stop() {
        this.active = false;
        this.isThinking = false;
        this.roomId = null;
        this.aiId = null;

        if (this.checkTimer) {
            clearInterval(this.checkTimer);
            this.checkTimer = null;
        }
        if (this.thinkTimer) {
            clearTimeout(this.thinkTimer);
            this.thinkTimer = null;
        }
        for (const t of this.replyTimers) {
            clearTimeout(t);
        }
        this.replyTimers.clear();
    }

    findPlayers(data, roomId) {
        const list = Object.values(data.players || {}).filter(p => p.room_id === roomId);
        const victimPlayer = list.find(p => p.role === 'victim');
        const aiPlayer = (this.aiId && data.players[this.aiId]?.room_id === roomId)
            ? data.players[this.aiId]
            : list.find(p => p.role === 'criminal');
        return { victimPlayer, aiPlayer };
    }

    async checkTurnReady() {
        if (!this.active || !this.roomId || this.isThinking) return;

        const targetRoomId = this.roomId;
        const data = window.apiService.getLocalData();
        const room = data.rooms[targetRoomId];
        if (!room || room.status !== 'playing') {
            this.stop();
            return;
        }

        const { victimPlayer, aiPlayer } = this.findPlayers(data, targetRoomId);
        if (!victimPlayer || !aiPlayer) return;

        const currentTurn = room.current_turn || 1;
        if (victimPlayer.is_turn_ready === currentTurn && aiPlayer.is_turn_ready !== currentTurn) {
            this.isThinking = true;
            this.thinkTimer = setTimeout(async () => {
                this.thinkTimer = null;
                try {
                    if (!this.active || this.roomId !== targetRoomId) return;
                    await this.executeAiTurn(targetRoomId);
                } catch (err) {
                    console.error('AI turn error:', err);
                } finally {
                    this.isThinking = false;
                }
            }, 900);
        }
    }

    async executeAiTurn(targetRoomId) {
        if (!this.active || this.roomId !== targetRoomId) return;

        const data = window.apiService.getLocalData();
        const room = data.rooms[targetRoomId];
        if (!room || room.status !== 'playing') {
            this.stop();
            return;
        }

        const { victimPlayer, aiPlayer } = this.findPlayers(data, targetRoomId);
        if (!victimPlayer || !aiPlayer) return;
        const currentTurn = room.current_turn || 1;
        if (victimPlayer.is_turn_ready !== currentTurn || aiPlayer.is_turn_ready === currentTurn) return;

        const isVictimBlocked = victimPlayer.is_blocked === 1;
        const validMoves = window.mapManager.getValidMoves(aiPlayer.current_node);
        if (!validMoves || validMoves.length === 0) return;

        let nextNode = null;
        if (!isVictimBlocked) {
            // ブロック前: 被害者の位置を把握し最短経路で接近
            const shortestPath = window.mapManager.getShortestPath(aiPlayer.current_node, victimPlayer.current_node);
            if (shortestPath && shortestPath.length > 1) {
                nextNode = shortestPath[1];
            } else {
                nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
            }
        } else {
            // ブロック後: 追跡通信が遮断され位置を見失うため、被害者から離れる方向を優先して探索
            const currentDist = window.mapManager.getDistance(aiPlayer.current_node, victimPlayer.current_node);
            let maxDist = -1;
            let awayMoves = [];

            for (const move of validMoves) {
                const dist = window.mapManager.getDistance(move, victimPlayer.current_node);
                if (dist > maxDist) {
                    maxDist = dist;
                    awayMoves = [move];
                } else if (dist === maxDist) {
                    awayMoves.push(move);
                }
            }

            if (awayMoves.length > 0 && maxDist >= currentDist) {
                nextNode = awayMoves[Math.floor(Math.random() * awayMoves.length)];
            } else {
                nextNode = validMoves[Math.floor(Math.random() * validMoves.length)];
            }
        }

        // ブロック済みならチャットも遮断して送信しない
        let chatText = '';
        if (!isVictimBlocked) {
            const isKids = window.languageManager && window.languageManager.isKidsMode;
            const isNight = room.map_theme === 'night_town' || room.map_theme === 'night';
            const dist = window.mapManager.getDistance(aiPlayer.current_node, victimPlayer.current_node);
            const deceptivePool = isNight
                ? (isKids ? this.kidsNightDeceptiveChats : this.nightDeceptiveChats)
                : (isKids ? this.kidsResidentialDeceptiveChats : this.residentialDeceptiveChats);
            const pool = dist <= 2
                ? (isKids ? this.kidsChasingChats : this.chasingChats)
                : deceptivePool;
            chatText = pool[Math.floor(Math.random() * pool.length)];
        }

        await window.apiService.submitTurnAction(targetRoomId, aiPlayer.id, nextNode, chatText);

        if (this.active && window.gameManager) {
            window.gameManager.syncGameState();
        }
    }

    async onPlayerChat() {
        if (!this.active || !this.roomId) return;

        const targetRoomId = this.roomId;
        const data = window.apiService.getLocalData();
        const { victimPlayer } = this.findPlayers(data, targetRoomId);
        if (!victimPlayer || victimPlayer.is_blocked === 1) return;

        const timerId = setTimeout(async () => {
            this.replyTimers.delete(timerId);
            if (!this.active || this.roomId !== targetRoomId) return;

            const currentData = window.apiService.getLocalData();
            const room = currentData.rooms[targetRoomId];
            if (!room || room.status !== 'playing') return;

            const { victimPlayer: currentVictim, aiPlayer } = this.findPlayers(currentData, targetRoomId);
            if (!currentVictim || !aiPlayer || currentVictim.is_blocked === 1) return;

            const isKids = window.languageManager && window.languageManager.isKidsMode;
            const defaultReplies = [
                'どこにいるの？写真送ってよ',
                'そっちに向かってるよ！',
                '近くにいる気がするんだけどな',
                '急にどうしたの？',
                '大丈夫？すぐ助けに行くからね',
                '待ってて、すぐ合流できるよ'
            ];
            const kidsReplies = [
                'どこに いるの？しゃしん おくってよ',
                'そっちに むかってるよ！',
                'ちかくに いる きがするんだけどな',
                'きゅうに どうしたの？',
                'だいじょうぶ？すぐ たすけに いくからね',
                'まってて、すぐ あえるよ'
            ];

            const pool = isKids ? kidsReplies : defaultReplies;
            const reply = pool[Math.floor(Math.random() * pool.length)];
            try {
                await window.apiService.sendChat(targetRoomId, aiPlayer.id, reply);
                if (this.active && window.gameManager) {
                    window.gameManager.syncGameState();
                }
            } catch (e) {
                // ブロック直後や終了直後の競合は無視
            }
        }, 1200);

        this.replyTimers.add(timerId);
    }
}

// グローバルインスタンス
window.aiCriminal = new AiCriminal();
