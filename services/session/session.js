const { nanoid } = require('nanoid');
const log = require('../../utils/core/logger.js');
const fileManager = require('../../utils/core/fileMng.js');

class Session {
    // Lưu vết tất cả các phiên trò chuyện đang hoạt động trong bộ nhớ RAM
    static activeSessions = new Set();

    constructor(existingSessionId = null, filename = null) {
        this.sessionId = existingSessionId || nanoid(16);
        this.lastMessageTime = new Date();
        this.turns = [];
        this.filename = filename; // Lưu vết tên file tương ứng của session
        
        // Trì hoãn ghi đĩa (Debounced Flush) nhằm tiết kiệm I/O đĩa cứng tối ưu
        this.flushTimeout = null;
        this.writeQueue = Promise.resolve();
        
        this.isInited = this.init(filename);

        // Đăng ký phiên vào danh sách theo dõi tĩnh
        Session.activeSessions.add(this);

        log.info(`Session ${this.sessionId} initialized.`);
    }

    async init(filename) {
        try {
            await fileManager.initSessionHistory(this.sessionId, {}, "", filename);
        } catch (e) {
            log.alert("Failed to init the session", e);
        }
    }

    async addTurn(role, text, isThought = false, attachments = [], toolCalls = null, toolResult = null, metadata = null) {
        await this.isInited;

        const turn = {
            attachments, text, role, createTime: new Date().toISOString(), isThought
        };

        if (toolCalls) turn.toolCalls = toolCalls;
        if (toolResult) turn.toolResult = toolResult;
        if (metadata) turn.metadata = metadata; // Ghi nhận metadata tùy chỉnh của Swarm / Agent

        this.turns.push(turn);
        
        // Trì hoãn ghi đĩa (Debounce) để gom cụm các lượt ghi liên tiếp trong 1.5s
        if (this.flushTimeout) {
            clearTimeout(this.flushTimeout);
        }

        this.flushTimeout = setTimeout(() => {
            this.writeQueue = this.writeQueue.then(async () => {
                try {
                    const sessionFile = this.filename || `${this.sessionId}.json`;
                    const sessionData = await fileManager.readHistorySession(sessionFile);
                    if (sessionData) {
                        sessionData.turns = this.turns;
                        await fileManager.writeHistorySession(sessionFile, sessionData);
                        log.info(`[Session] Debounced disk flush completed for: ${sessionFile}`);
                    } else {
                        await fileManager.appendTurnToSession(this.sessionId, turn);
                    }
                } catch (e) {
                    log.alert("Error flusing debounced session turns to disk:", e);
                }
            });
        }, 1500);
    }

    /**
     * Đồng bộ khẩn cấp lập tức (Emergency Immediate Flush)
     * Ngăn chặn hoàn toàn việc mất mát dữ liệu turns khi tắt ứng dụng hoặc kết thúc session
     */
    async flushImmediately() {
        if (this.flushTimeout) {
            clearTimeout(this.flushTimeout);
            this.flushTimeout = null;
        }
        await this.isInited;

        // Đóng gói tác vụ ghi vào hàng đợi tuần tự để tránh tranh chấp I/O đĩa cứng
        this.writeQueue = this.writeQueue.then(async () => {
            try {
                const sessionFile = this.filename || `${this.sessionId}.json`;
                const sessionData = await fileManager.readHistorySession(sessionFile);
                if (sessionData) {
                    sessionData.turns = this.turns;
                    await fileManager.writeHistorySession(sessionFile, sessionData);
                    log.info(`[Session] Emergency immediate disk flush completed for: ${sessionFile}`);
                }
            } catch (e) {
                log.alert("[Session] Emergency immediate flush failed:", e);
            }
        });

        // Chờ đợi Promise ghi đĩa thực tế hoàn tất trước khi giải phóng luồng
        await this.writeQueue;
    }

    getTurns() {
        return this.turns;
    }

    getSessionId() {
        return this.sessionId;
    }

    async endSession() {
        await this.flushImmediately();
        Session.activeSessions.delete(this);
        log.info(`Session ${this.sessionId} ended.`);
    }
}

module.exports = Session;