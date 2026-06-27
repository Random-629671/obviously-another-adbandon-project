const { nanoid } = require('nanoid');
const log = require('../utils/logger.js');
const fileManager = require('../utils/fileMng.js');

class Session {
    constructor(existingSessionId = null, filename = null) {
        this.sessionId = existingSessionId || nanoid(16);
        this.lastMessageTime = new Date();
        this.turns = [];
        
        this.isInited = this.init(filename);
        log.info(`Session ${this.sessionId} initialized.`);
    }

    async init(filename) {
        try {
            await fileManager.initSessionHistory(this.sessionId, {}, "", filename);
        } catch (e) {
            log.alert("Failed to init the session", e);
        }
    }

    async addTurn(role, text, isThought = false, attachments = []) {
        await this.isInited;

        const turn = {
            attachments, text, role, createTime: new Date().toISOString(), isThought
        }

        this.turns.push(turn);
        
        try {
            await fileManager.appendTurnToSession(this.sessionId, turn);
        } catch (e) {
            log.alert("Error adding turn to session:", e);
        }
    }

    getTurns() {
        return this.turns;
    }

    getSessionId() {
        return this.sessionId;
    }

    async endSession() {
        log.info(`Session ${this.sessionId} ended.`);
    }
}

module.exports = Session;