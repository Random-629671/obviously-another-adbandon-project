const path = require('path');
const { nanoid } = require('nanoid');
const log = require('../../utils/core/logger.js');
const fileManager = require('../../utils/core/fileMng.js');

class Session {
    static activeSessions = new Set();

    static removeSession(sessionId) {
        for (const session of Session.activeSessions) {
            if (session.sessionId === sessionId) {
                if (session.flushTimeout) {
                    clearTimeout(session.flushTimeout);
                    session.flushTimeout = null;
                }
                Session.activeSessions.delete(session);
                log.info(`[Session] Pruned session ${sessionId} from active sessions registry.`);
                break;
            }
        }
    }

    constructor(existingSessionId = null, filename = null, initialSystemInstruction = "") {
        this.sessionId = existingSessionId || nanoid(16);
        this.lastMessageTime = new Date();
        this.turns = [];
        this.filename = filename;
        this.systemInstruction = initialSystemInstruction || "";
        
        this.flushTimeout = null;
        this.writeQueue = Promise.resolve();
        
        this.isInited = this.init(filename);
        Session.activeSessions.add(this);

        log.info(`Session ${this.sessionId} initialized.`);
    }

    async init(filename) {
        try {
            await fileManager.initSessionHistory(this.sessionId, {}, this.systemInstruction, filename);
            const sessionFile = filename || (fileManager.currentSessionHistoryPath() ? path.basename(fileManager.currentSessionHistoryPath()) : `${this.sessionId}.json`);
            const existingData = await fileManager.readHistorySession(sessionFile);
            if (existingData) {
                if (Array.isArray(existingData.turns) && this.turns.length === 0) {
                    this.turns = [...existingData.turns];
                }
                if (existingData.systemInstruction && !this.systemInstruction) {
                    this.systemInstruction = existingData.systemInstruction;
                }
            }
        } catch (e) {
            log.alert("Failed to init the session", e);
        }
    }

    getSystemInstruction() {
        return this.systemInstruction;
    }

    async setSystemInstruction(newInstruction) {
        await this.isInited;
        this.systemInstruction = newInstruction || "";
        await this.flushImmediately();
        log.info(`[Session] Updated system instruction for ${this.sessionId}`);
    }

    async addTurn(role, text, isThought = false, attachments = [], toolCalls = null, toolResult = null, metadata = null) {
        await this.isInited;

        const turn = {
            attachments, text, role, createTime: new Date().toISOString(), isThought
        };

        if (toolCalls) turn.toolCalls = toolCalls;
        if (toolResult) turn.toolResult = toolResult;
        if (metadata) turn.metadata = metadata;

        this.turns.push(turn);
        
        if (this.flushTimeout) {
            clearTimeout(this.flushTimeout);
            this.flushTimeout = null;
        }

        this.flushTimeout = setTimeout(() => {
            this.flushTimeout = null;
            this.writeQueue = this.writeQueue.then(async () => {
                try {
                    const sessionFile = this.filename || (fileManager.currentSessionHistoryPath() ? path.basename(fileManager.currentSessionHistoryPath()) : `${this.sessionId}.json`);
                    const sessionData = await fileManager.readHistorySession(sessionFile);
                    if (sessionData) {
                        sessionData.turns = [...this.turns];
                        sessionData.systemInstruction = this.systemInstruction || sessionData.systemInstruction || "";
                        await fileManager.writeHistorySession(sessionFile, sessionData);
                        log.info(`[Session] Debounced disk flush completed for: ${sessionFile}`);
                    } else {
                        const initialStructure = {
                            title: "New Conversation",
                            modelParam: {},
                            systemInstruction: this.systemInstruction || "",
                            turns: [...this.turns]
                        };
                        await fileManager.writeHistorySession(sessionFile, initialStructure);
                        log.info(`[Session] Debounced disk flush created session with all turns for: ${sessionFile}`);
                    }
                } catch (e) {
                    log.alert("Error flushing debounced session turns to disk:", e);
                }
            });
        }, 1500);
    }

    async flushImmediately() {
        if (this.flushTimeout) {
            clearTimeout(this.flushTimeout);
            this.flushTimeout = null;
        }
        await this.isInited;

        this.writeQueue = this.writeQueue.then(async () => {
            try {
                const sessionFile = this.filename || (fileManager.currentSessionHistoryPath() ? path.basename(fileManager.currentSessionHistoryPath()) : `${this.sessionId}.json`);
                const sessionData = await fileManager.readHistorySession(sessionFile);
                if (sessionData) {
                    sessionData.turns = [...this.turns];
                    sessionData.systemInstruction = this.systemInstruction || sessionData.systemInstruction || "";
                    await fileManager.writeHistorySession(sessionFile, sessionData);
                    log.info(`[Session] Emergency immediate disk flush completed for: ${sessionFile}`);
                } else {
                    const initialStructure = {
                        title: "New Conversation",
                        modelParam: {},
                        systemInstruction: this.systemInstruction || "",
                        turns: [...this.turns]
                    };
                    await fileManager.writeHistorySession(sessionFile, initialStructure);
                    log.info(`[Session] Emergency immediate disk flush created session with all turns for: ${sessionFile}`);
                }
            } catch (e) {
                log.alert("[Session] Emergency immediate flush failed:", e);
            }
        });

        await this.writeQueue;
    }

    getTurns() {
        return this.turns;
    }

    getSessionId() {
        return this.sessionId;
    }

    destroy() {
        if (this.flushTimeout) {
            clearTimeout(this.flushTimeout);
            this.flushTimeout = null;
        }
        Session.activeSessions.delete(this);
        log.info(`Session ${this.sessionId} dereferenced and destroyed.`);
    }

    async endSession() {
        if (this.flushTimeout) {
            clearTimeout(this.flushTimeout);
            this.flushTimeout = null;
        }
        await this.flushImmediately();
        Session.activeSessions.delete(this);
        log.info(`Session ${this.sessionId} ended.`);
    }
}

module.exports = Session;