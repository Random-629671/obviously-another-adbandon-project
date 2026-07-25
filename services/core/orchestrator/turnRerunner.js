const path = require('path');
const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const fileManager = require('../../../utils/core/fileMng.js');
const historyManager = require('../../session/historyManager.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const rateLimiter = require('../../../utils/core/rateLimiter.js');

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

        let historyPool = sessionData.turns.slice(0, modelTurnIndex);
        const { result: sanitizedPool, mutated } = historyManager.sanitizeSessionTurns(historyPool);
        
        if (sanitizedPool.length === 0) {
            log.warn("[Orchestrator] Chạy lại thất bại: Lịch sử rỗng.");
            return;
        }

        if (mutated) {
            sessionData.turns.splice(0, modelTurnIndex, ...sanitizedPool);
            modelTurnIndex = sanitizedPool.length;
        }

        const promptTurns = [sanitizedPool[sanitizedPool.length - 1]];
        const historyTurns = sanitizedPool.slice(0, sanitizedPool.length - 1);

        const state = stateManager.getState();
        const constants = projectConstantsHandler.getConstantsSync();
        const chatMode = state.config.chatMode || constants.defaults?.chatMode || "neuro";

        let accumulatedText = "";
        let accumulatedThoughts = "";
        let replacementTurns = [];

        const mockSessionScope = { filename };

        if (chatMode === "normal") {
            const streamBuffer = { text: "", thoughts: "", timer: null };

            const flushRerunBuffer = () => {
                if (!streamBuffer.text && !streamBuffer.thoughts) return;
                const segments = [];
                if (streamBuffer.thoughts) {
                    segments.push({ tone: "thinking", message: streamBuffer.thoughts, isChunk: true, isDone: false, isThought: true });
                    streamBuffer.thoughts = "";
                }
                if (streamBuffer.text) {
                    segments.push({ tone: "neutral", message: streamBuffer.text, isChunk: true, isDone: false, isThought: false });
                    streamBuffer.text = "";
                }
                sendChatMessageToUI(segments, {}, mockSessionScope);
                streamBuffer.timer = null;
            };

            await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                if (isThought) {
                    accumulatedThoughts += chunk;
                    streamBuffer.thoughts += chunk;
                } else {
                    accumulatedText += chunk;
                    streamBuffer.text += chunk;
                }

                if (!streamBuffer.timer) {
                    const flushTiming = constants.typing?.streamBufferFlushIntervalMs || 30;
                    streamBuffer.timer = setTimeout(flushRerunBuffer, flushTiming);
                }
            }));

            if (streamBuffer.timer) clearTimeout(streamBuffer.timer);
            flushRerunBuffer();

            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], {}, mockSessionScope);

            if (accumulatedThoughts.trim()) {
                replacementTurns.push({
                    role: "model",
                    text: accumulatedThoughts.trim(),
                    isThought: true,
                    createTime: new Date().toISOString()
                });
            }
            if (accumulatedText.trim()) {
                replacementTurns.push({
                    role: "model",
                    text: accumulatedText.trim(),
                    isThought: false,
                    createTime: new Date().toISOString()
                });
            }

        } else {
            const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns));
            if (result && result.segments) {
                let actualThoughts = "";
                let responseText = "";

                result.segments.forEach(seg => {
                    if (seg.tone === "thinking" || seg.isThought) {
                        actualThoughts += seg.message + "\n";
                    } else {
                        responseText += seg.message + "\n";
                    }
                });

                if (actualThoughts.trim()) {
                    replacementTurns.push({
                        role: "model",
                        text: actualThoughts.trim(),
                        isThought: true,
                        createTime: new Date().toISOString()
                    });
                }
                if (responseText.trim()) {
                    replacementTurns.push({
                        role: "model",
                        text: responseText.trim(),
                        isThought: false,
                        createTime: new Date().toISOString()
                    });
                }
                sendChatMessageToUI(result.segments, {}, mockSessionScope);
            }
            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], {}, mockSessionScope);
        }

        sessionData.turns.splice(modelTurnIndex);
        sessionData.turns.push(...replacementTurns);

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) {
            throw new Error(res.error || "Ghi tệp tin rerun thất bại.");
        }
        log.info("[Orchestrator] Rerun lưu thành công.");

        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            currentSession.turns = [...sessionData.turns];
        }

    } catch (error) {
        log.alert("[Orchestrator] Lỗi hệ thống khi chạy lại câu trả lời:", error);
        sendChatMessageToUI([{ tone: "serious", message: "[ERROR] Gặp sự cố không mong muốn khi rerun.", isChunk: true, isDone: true, isFinal: true }], {}, { filename });
    }
}

module.exports = {
    rerunTurn
};
