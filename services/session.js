const { nanoid } = require('nanoid');
const log = require('../utils/logger.js');
const fileManager = require('../utils/fileMng.js');

class Session {
    constructor(existingSessionId = null, filename = null) {
        this.sessionId = existingSessionId || nanoid(16);
        this.lastMessageTime = new Date();
        this.turns = [];
        this.filename = filename; // Lưu vết tên file tương ứng của session
        
        // Khởi tạo hàng đợi ghi tuần tự chống Race Condition
        this.writeQueue = Promise.resolve();
        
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

    async addTurn(role, text, isThought = false, attachments = [], toolCalls = null, toolResult = null) {
        await this.isInited;

        const turn = {
            attachments, text, role, createTime: new Date().toISOString(), isThought
        };

        // Lưu thông tin gọi/kết quả hàm native trực tiếp vào lượt hội thoại lịch sử
        if (toolCalls) turn.toolCalls = toolCalls;
        if (toolResult) turn.toolResult = toolResult;

        this.turns.push(turn);
        
        // Đẩy tiến trình ghi tệp vào hàng đợi tuần tự
        this.writeQueue = this.writeQueue.then(async () => {
            try {
                await fileManager.appendTurnToSession(this.sessionId, turn);
            } catch (e) {
                log.alert("Error adding turn to session:", e);
            }
        });
        
        // Đợi tiến trình ghi hiện tại hoàn tất trước khi kết thúc hàm
        await this.writeQueue;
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