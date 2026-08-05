const path = require('path');
const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const fileManager = require('../../../utils/core/fileMng.js');
const historyManager = require('../../session/historyManager.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const { preprocessAndDispatch } = require('./queryPreprocessor.js');
const { sendMessage: originalSendMessage } = require('./messageSender.js');

async function rerunTurn({
    filename,
    turnIndex,
    api,
    sendChatMessageToUI,
    currentSession
}) {
    log.info(`[Orchestrator] Tiến hành Rerunning lượt ở index ${turnIndex} trong session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) {
            log.warn("[Orchestrator] Chạy lại thất bại: Không tìm thấy dữ liệu session.");
            return;
        }

        const targetTurn = sessionData.turns[turnIndex];
        if (!targetTurn) return;

        let modelTurnIndex = turnIndex;
        if (targetTurn.role === 'user') {
            modelTurnIndex = turnIndex + 1;
        }

        // Kiểm tra và đón đầu các lệnh đặc biệt (/swarm hoặc /agent) trước khi gửi cho LLM thông thường
        const userTurn = targetTurn.role === 'user' ? targetTurn : (turnIndex > 0 ? sessionData.turns[turnIndex - 1] : null);
        const state = stateManager.getState();
        const constants = projectConstantsHandler.getConstantsSync();
        const chatMode = state.config.chatMode || constants.defaults?.chatMode || "neuro";

        if (userTurn && userTurn.role === 'user' && typeof userTurn.text === 'string') {
            const trimmedText = userTurn.text.trim().toLowerCase();
            if (trimmedText.startsWith('/swarm') || trimmedText.startsWith('/agent')) {
                log.info(`[Orchestrator] Phát hiện lệnh đặc biệt trong Rerun: ${userTurn.text}`);
                
                // Cắt tỉa lịch sử hội thoại trên đĩa trước khi khởi động xử lý lệnh mới
                sessionData.turns.splice(modelTurnIndex);
                await fileManager.writeHistorySession(filename, sessionData);
                
                // Đồng bộ mảng turns trong RAM bộ nhớ phiên hoạt động
                if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
                    if (typeof currentSession.getTurns === 'function') {
                        const sTurns = currentSession.getTurns();
                        sTurns.splice(0, sTurns.length, ...sessionData.turns);
                    } else if (Array.isArray(currentSession.turns)) {
                        currentSession.turns = [...sessionData.turns];
                    }
                }

                const isCommandHandled = await preprocessAndDispatch({
                    textContent: userTurn.text,
                    sessionScope: currentSession,
                    api,
                    chatMode,
                    sendChatMessageToUI
                });

                if (isCommandHandled) {
                    log.info("[Orchestrator] Lệnh đặc biệt đã được xử lý xong trong Rerun.");
                    return;
                }
            }
        }

        // Cắt tỉa lịch sử hội thoại trên đĩa cho lượt LLM thông thường
        sessionData.turns.splice(modelTurnIndex);
        const { result: sanitizedPool } = historyManager.sanitizeSessionTurns(sessionData.turns);
        sessionData.turns = sanitizedPool;

        await fileManager.writeHistorySession(filename, sessionData);
        log.info("[Orchestrator] Đã cắt tỉa và lưu bối cảnh rerun.");

        // Đồng bộ mảng turns trong RAM bộ nhớ phiên hoạt động
        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            if (typeof currentSession.getTurns === 'function') {
                const sTurns = currentSession.getTurns();
                sTurns.splice(0, sTurns.length, ...sessionData.turns);
            } else if (Array.isArray(currentSession.turns)) {
                currentSession.turns = [...sessionData.turns];
            }
        }

        // Tái sử dụng hoàn toàn messageSender.js để gọi LLM gửi tin nhắn
        await originalSendMessage({
            sessionScope: currentSession,
            api,
            sendChatMessageToUI,
            textContent: userTurn ? userTurn.text : "",
            initialTurnsCount: sanitizedPool.length
        });

    } catch (error) {
        log.alert("[Orchestrator] Lỗi hệ thống khi chạy lại câu trả lời:", error);
        
        const errorText = `[ERROR] Gặp sự cố không mong muốn khi rerun: ${error.message}`;
        if (currentSession) {
            await currentSession.addTurn("model", errorText, false);
            await currentSession.flushImmediately();
        }

        sendChatMessageToUI([{ tone: "serious", message: errorText, isChunk: true, isDone: true, isFinal: true }], {}, { filename });
    }
}

module.exports = {
    rerunTurn
};