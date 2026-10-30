const path = require('path');
const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const fileManager = require('../../../utils/core/fileMng.js');
const historyManager = require('../../session/historyManager.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const { preprocessAndDispatch } = require('./queryPreprocessor.js');
const { sendMessage: originalSendMessage } = require('./messageSender.js');
const { createErrorSegment } = require('./segmentFactory.js');

async function rerunTurn({
    filename,
    turnIndex,
    index,
    api,
    sendChatMessageToUI,
    currentSession,
    uiCallback = null
}) {
    const targetIdx = (turnIndex !== undefined && turnIndex !== null) ? turnIndex : index;
    log.info(`[Orchestrator] Bắt đầu xử lý Rerun tại index: ${targetIdx} trong session: ${filename}`);

    try {
        if (currentSession && typeof currentSession.flushImmediately === 'function') {
            await currentSession.flushImmediately();
        }

        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !Array.isArray(sessionData.turns) || sessionData.turns.length === 0) {
            log.warn(`[Orchestrator] Không tìm thấy lượt hội thoại hợp lệ để rerun trong session: ${filename}`);
            return { success: false, error: 'empty_session' };
        }

        if (typeof targetIdx !== 'number' || targetIdx < 0 || targetIdx >= sessionData.turns.length) {
            log.warn(`[Orchestrator] Target index ${targetIdx} nằm ngoài phạm vi turns (tổng: ${sessionData.turns.length})`);
            return { success: false, error: 'index_out_of_bounds' };
        }

        let userIndex = -1;
        if (sessionData.turns[targetIdx].role === 'user') {
            userIndex = targetIdx;
        } else {
            for (let i = targetIdx; i >= 0; i--) {
                if (sessionData.turns[i].role === 'user') {
                    userIndex = i;
                    break;
                }
            }
        }

        if (userIndex === -1) {
            log.warn(`[Orchestrator] Không tìm thấy lượt của người dùng (user turn) trước index ${targetIdx}`);
            return { success: false, error: 'no_preceding_user_turn' };
        }

        const userTurn = sessionData.turns[userIndex];
        const cutoffIndex = userIndex + 1;

        sessionData.turns.splice(cutoffIndex);
        const { result: sanitizedPool } = historyManager.sanitizeSessionTurns(sessionData.turns);
        sessionData.turns = sanitizedPool;

        await fileManager.writeHistorySession(filename, sessionData);
        log.info(`[Orchestrator] Đã cắt tỉa session từ index ${cutoffIndex}, giữ lại ${sessionData.turns.length} turns.`);

        if (currentSession) {
            const activePath = fileManager.currentSessionHistoryPath();
            const isActiveSession = (currentSession.filename === filename) || (activePath && path.basename(activePath) === filename);
            if (isActiveSession) {
                if (typeof currentSession.getTurns === 'function') {
                    const sTurns = currentSession.getTurns();
                    sTurns.splice(0, sTurns.length, ...sessionData.turns);
                } else if (Array.isArray(currentSession.turns)) {
                    currentSession.turns = [...sessionData.turns];
                }
            }
        }

        const state = stateManager.getState();
        const constants = projectConstantsHandler.getConstantsSync();
        const chatMode = state.config?.chatMode || constants.defaults?.chatMode || 'normal';

        if (userTurn && userTurn.role === 'user' && typeof userTurn.text === 'string') {
            const trimmedText = userTurn.text.trim().toLowerCase();
            if (trimmedText.startsWith('/swarm') || trimmedText.startsWith('/agent')) {
                log.info(`[Orchestrator] Thực thi lệnh đặc biệt trong Rerun: ${userTurn.text}`);
                const isCommandHandled = await preprocessAndDispatch({
                    textContent: userTurn.text,
                    sessionScope: currentSession,
                    api,
                    chatMode,
                    sendChatMessageToUI,
                    uiCallback
                });

                if (isCommandHandled) {
                    return { success: true, cutoffIndex, userIndex };
                }
            }
        }

        const fallbackPromptText = userTurn ? userTurn.text : (sessionData.turns[0]?.text || "Hello");
        const userAttachments = userTurn?.attachments || (userTurn?.attachment ? [userTurn.attachment] : []);

        await originalSendMessage({
            sessionScope: currentSession,
            api,
            uiCallback,
            sendChatMessageToUI,
            textContent: fallbackPromptText,
            attachments: userAttachments,
            initialTurnsCount: sanitizedPool.length
        });

        return {
            success: true,
            cutoffIndex,
            userIndex
        };

    } catch (error) {
        log.alert(`[Orchestrator] Lỗi nghiêm trọng khi thực hiện rerunTurn: ${error.message}`, error);

        const errorText = `[ERROR] Gặp sự cố không mong muốn khi rerun: ${error.message}`;
        if (currentSession && typeof currentSession.addTurn === 'function') {
            await currentSession.addTurn('model', errorText, false, [], null, null, { isError: true });
            await currentSession.flushImmediately();
        }

        if (uiCallback) {
            uiCallback('error', errorText, { filename });
        }

        sendChatMessageToUI([
            createErrorSegment({ message: errorText, meta: { totalTurns: currentSession?.getTurns?.().length || 0 } })
        ], {}, { filename });

        return {
            success: false,
            error: error.message
        };
    }
}

module.exports = {
    rerunTurn
};