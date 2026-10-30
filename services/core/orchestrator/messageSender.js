const { BrowserWindow } = require('electron');
const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const fileManager = require('../../../utils/core/fileMng.js');
const titleGenerator = require('../titleGenerator.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const codingManager = require('../../coding/codingManager.js');
const { buildDefaultSystemInstruction } = require('../../../data/prompt/promptPart/systemInstruction.js');
const { runToolCallingLoop, createErrorSegment } = require('./toolExecutor.js');

async function sendMessage({
    sessionScope,
    api,
    uiCallback,
    sendChatMessageToUI,
    textContent,
    initialTurnsCount
}) {
    await codingManager.preSendHook();

    const state = stateManager.getState();
    const constants = projectConstantsHandler.getConstantsSync();
    
    const chatMode = state.config?.chatMode || constants.defaults?.chatMode || "normal";
    const maxLoops = constants.orchestrator?.maxToolCallingLoop || 5;

    let activeSystemInstruction = sessionScope.getSystemInstruction();
    if (!activeSystemInstruction) {
        activeSystemInstruction = buildDefaultSystemInstruction(state, state.config);
        if (typeof sessionScope.setSystemInstruction === 'function') {
            sessionScope.setSystemInstruction(activeSystemInstruction);
        }
    }

    try {
        const getPromptTurns = () => {
            const turns = sessionScope.getTurns();
            let lastModelIndex = -1;
            for (let i = turns.length - 2; i >= 0; i--) {
                if (turns[i].role === "model") {
                    lastModelIndex = i;
                    break;
                }
            }
            lastModelIndex = Math.min(lastModelIndex, turns.length - 2);
            return turns.slice(lastModelIndex + 1);
        };

        const turns = sessionScope.getTurns();
        let lastModelIndex = -1;
        for (let i = turns.length - 2; i >= 0; i--) {
            if (turns[i].role === "model") {
                lastModelIndex = i;
                break;
            }
        }
        lastModelIndex = Math.min(lastModelIndex, turns.length - 2);
        
        const rawHistoryTurns = turns.slice(0, lastModelIndex + 1);
        const historyTurns = rawHistoryTurns.filter(t => !t.metadata?.isSwarmInternal);

        const loopResult = await runToolCallingLoop({
            sessionScope,
            api,
            sendChatMessageToUI,
            getPromptTurns,
            historyTurns,
            maxLoops,
            chatMode,
            uiType: "text",
            autoCommitHooks: true,
            requestContext: { 
                chatMode,
                systemInstructionOverride: activeSystemInstruction 
            }
        });

        if (uiCallback && chatMode === "neuro" && loopResult.segments) {
            uiCallback('bot', loopResult.segments, { totalTokens: loopResult.totalTokens, filename: sessionScope.filename });
        }

        const currentFilename = sessionScope.filename;
        const fallbackTitle = constants.orchestrator?.fallbackSessionTitle || "Untitled Chat";
        
        if (currentFilename && initialTurnsCount === 0) {
            fileManager.readHistorySession(currentFilename).then(async (sessionData) => {
                if (sessionData && (sessionData.title === "New Conversation" || sessionData.title === fallbackTitle)) {
                    log.info("[Orchestrator] Đang sinh tiêu đề tự động ngầm...");
                    try {
                        const allTurns = sessionScope.getTurns();
                        const userText = textContent;
                        const botText = allTurns.find(t => t.role === 'model' && !t.isThought)?.text || "";
                        const generatedTitle = await titleGenerator.generateAutoTitle(userText, botText, api);
                        const renameResult = await fileManager.renameHistorySession(currentFilename, generatedTitle);
                        if (renameResult.success) {
                            const win = BrowserWindow.getAllWindows()[0];
                            if (win && !win.isDestroyed()) {
                                win.webContents.send('session-renamed', { filename: currentFilename, newTitle: generatedTitle });
                            }
                        }
                    } catch (err) {
                        log.warn("[Orchestrator] Sinh tiêu đề tự động nền gặp lỗi:", err);
                    }
                }
            }).catch(() => {});
        }

    } catch (error) {
        log.alert("[Orchestrator] Lỗi xử lý gửi tin nhắn trong vòng lặp chính:", error);
        
        const errorText = error.message || "Hệ thống gặp lỗi kết xuất trong thời gian thực.";
        if (sessionScope) {
            await sessionScope.addTurn("model", errorText, false, [], null, null, { isError: true });
            await sessionScope.flushImmediately();
        }

        if (uiCallback) {
            uiCallback('error', errorText, { filename: sessionScope?.filename });
        }
        sendChatMessageToUI([
            createErrorSegment({ message: errorText, meta: { totalTurns: sessionScope?.getTurns().length } })
        ], {}, sessionScope);
    }
}

module.exports = {
    sendMessage
};