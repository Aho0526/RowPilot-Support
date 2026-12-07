/**
 * プレイヤー管理モジュール (player.js)
 *
 * プレイヤーの情報・役割・移動履歴・ブロック状態を管理
 */

class PlayerManager {
    constructor() {
        this.myId = null;
        this.myName = 'あなた';
        this.myRole = 'victim';
        this.currentNode = null;
        this.selectedNextNode = null;
        this.trail = [];
        this.isBlocked = false;

        this.moveCooldownMs = 800;
        this.lastMoveTime = 0;

        this.opponent = null;
    }

    reset() {
        this.currentNode = null;
        this.selectedNextNode = null;
        this.trail = [];
        this.isBlocked = false;
        this.lastMoveTime = 0;
        this.opponent = null;
    }

    setMe(id, name, role, startNode) {
        this.myId = id;
        this.myName = name;
        this.myRole = role;
        this.currentNode = startNode;
        this.selectedNextNode = null;
        this.trail = startNode ? [startNode] : [];
        this.isBlocked = false;
        this.opponent = null;
    }

    canMoveNow() {
        const now = Date.now();
        return now - this.lastMoveTime >= this.moveCooldownMs;
    }

    recordMove(toNode) {
        this.currentNode = toNode;
        this.trail.push(toNode);
        this.lastMoveTime = Date.now();
    }

    updateOpponent(playerData) {
        this.opponent = playerData;
    }
}

// グローバルインスタンス
window.playerManager = new PlayerManager();
