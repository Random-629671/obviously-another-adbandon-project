const { nanoid } = require('nanoid');
const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const fileManager = require('../../../utils/core/fileMng.js');
const titleGenerator = require('../titleGenerator.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler');
const swarmOrchestrator = require('../../swarm/swarmOrchestrator.js');
const rateLimiter = require('../../../utils/core/rateLimiter.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');
const { executeSingleTool } = require('./toolExecutor.js');
const { executeIndependentAgent } = require('./independentAgent.js');

async function sendMessage({
    message,
    isSystem = false,
    sessionScope,
    api,
    uiCallback,
    sendChatMessageToUI
}) {
    const role = isSystem ? "system" : "user";
    let textContent = "";
    let attachments = [];

    if (typeof message === "string") {
        textContent = message;
    } else if (typeof message === "object" && message !== null) {
        textContent = message.message || "";
        attachments = message.attachments || [];
    }

    const initialTurnsCount = sessionScope.getTurns().length;
    await sessionScope.addTurn(role, textContent, false, attachments);

    const state = stateManager.getState();
    const constants = projectConstantsHandler.getConstantsSync();
    const chatMode = state.config.chatMode || constants.defaults?.chatMode || "neuro";

    const isSwarm = textContent.trim().toLowerCase().startsWith('/swarm');
    if (isSwarm) {
        let swarmQuery = textContent.trim().slice(6).trim();
        if (!swarmQuery) {
            const usageMsg = projectStringHandler.getString('swarmUsage');
            sendChatMessageToUI([{ tone: "neutral", message: usageMsg, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
            await sessionScope.addTurn("model", usageMsg, false);
            return;
        }

        try {
            await swarmOrchestrator.executeSwarm({
                swarmQuery,
                sessionScope,
                api,
                chatMode,
                sendChatMessageToUI,
                estimateSessionTokens
            });
        } catch (swarmErr) {
            log.alert("[Orchestrator] Swarm execution failed:", swarmErr);
            if (uiCallback) {
                uiCallback('error', `[Swarm Error] ${swarmErr.message}`, { filename: sessionScope.filename });
            }
            sendChatMessageToUI([{ tone: "serious", message: `[Swarm Error] ${swarmErr.message}`, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
        }
        return;
    }

    const isAgentCommand = textContent.trim().toLowerCase().startsWith('/agent');
    if (isAgentCommand) {
        let agentContent = textContent.trim().slice(6).trim();
        let spaceIdx = agentContent.indexOf(' ');
        let agentName = spaceIdx === -1 ? agentContent : agentContent.slice(0, spaceIdx).trim();
        let agentQuery = spaceIdx === -1 ? "" : agentContent.slice(spaceIdx).trim();

        if (!agentName) {
            const usageMsg = "[System] Cú pháp: /agent <agentname> <yêu cầu>";
            sendChatMessageToUI([{ tone: "neutral", message: usageMsg, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
            await sessionScope.addTurn("model", usageMsg, false);
            return;
        }

        try {
            await executeIndependentAgent({
                agentName,
                agentQuery,
                sessionScope,
                api,
                chatMode,
                sendChatMessageToUI
            });
        } catch (agentErr) {
            log.alert(`[Orchestrator] Agent ${agentName} execution failed:`, agentErr);
            sendChatMessageToUI([{ tone: "serious", message: `[Agent Error] ${agentErr.message}`, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
        }
        return;
    }

    let isFinishedFinal = false;
    try {
        let continueLoop = true;
        let loopCount = 0;
        const maxLoops = constants.orchestrator?.maxToolCallingLoop || 5;
        const executedToolCalls = [];

        while (continueLoop && loopCount < maxLoops) {
            const turns = sessionScope.getTurns();
            let lastModelIndex = -1;
            for (let i = turns.length - 2; i >= 0; i--) {
                if (turns[i].role === "model") {
                    lastModelIndex = i;
                    break;
                }
            }
            lastModelIndex = Math.min(lastModelIndex, turns.length - 2);

            const historyTurns = turns.slice(0, lastModelIndex + 1);
            const promptTurns = turns.slice(lastModelIndex + 1);

            let accumulatedText = "";
            let accumulatedThoughts = "";
            let totalTokens = null;

            if (chatMode === "normal") {
                const sessionStreamingBuffer = { text: "", thoughts: "", timer: null };

                const flushLocalBuffer = () => {
                    if (!sessionStreamingBuffer.text && !sessionStreamingBuffer.thoughts) return;
                    const segments = [];
                    if (sessionStreamingBuffer.thoughts) {
                        segments.push({ tone: "thinking", message: sessionStreamingBuffer.thoughts, isChunk: true, isDone: false, isThought: true });
                        sessionStreamingBuffer.thoughts = "";
                    }
                    if (sessionStreamingBuffer.text) {
                        segments.push({ tone: "neutral", message: sessionStreamingBuffer.text, isChunk: true, isDone: false, isThought: false });
                        sessionStreamingBuffer.text = "";
                    }
                    sendChatMessageToUI(segments, {}, sessionScope);
                    sessionStreamingBuffer.timer = null;
                };

                const queueLocalChunk = (chunk, isThought) => {
                    if (isThought) {
                        sessionStreamingBuffer.thoughts += chunk;
                    } else {
                        sessionStreamingBuffer.text += chunk;
                    }
                    if (!sessionStreamingBuffer.timer) {
                        const flushTiming = constants.typing?.streamBufferFlushIntervalMs || 30;
                        sessionStreamingBuffer.timer = setTimeout(flushLocalBuffer, flushTiming);
                    }
                };

                const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                    if (isThought) {
                        accumulatedThoughts += chunk;
                        queueLocalChunk(chunk, true);
                    } else {
                        accumulatedText += chunk;
                        queueLocalChunk(chunk, false);
                    }
                }));

                if (sessionStreamingBuffer.timer) clearTimeout(sessionStreamingBuffer.timer);
                flushLocalBuffer();

                if (result && result.segments && !result.functionCalls && accumulatedText.trim() === "" && accumulatedThoughts.trim() === "") {
                    sendChatMessageToUI(result.segments, {}, sessionScope);
                    let errorText = result.segments.map(s => s.message).join("\n");
                    await sessionScope.addTurn("model", errorText, false);
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
                    isFinishedFinal = true;
                    continueLoop = false;
                    break;
                }

                if (result && result.functionCalls && result.functionCalls.length > 0) {
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: false }], {}, sessionScope);
                    
                    if (accumulatedThoughts.trim()) {
                        await sessionScope.addTurn("model", accumulatedThoughts.trim(), true);
                    }

                    const toolCalls = result.functionCalls;
                    toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

                    await sessionScope.addTurn("model", accumulatedText.trim(), false, [], toolCalls);

                    const continueLoopObj = { value: true };
                    for (const call of toolCalls) {
                        await executeSingleTool({
                            call,
                            executedToolCalls,
                            sessionScope,
                            sendChatMessageToUI,
                            continueLoopObj,
                            isNeuro: false
                        });
                        if (!continueLoopObj.value) {
                            continueLoop = false;
                            break;
                        }
                    }
                    if (!continueLoop) break;
                    loopCount++;
                    continue;
                }

                if (accumulatedThoughts.trim()) await sessionScope.addTurn("model", accumulatedThoughts.trim(), true);
                if (accumulatedText.trim()) await sessionScope.addTurn("model", accumulatedText.trim(), false);

                totalTokens = estimateSessionTokens(sessionScope.getTurns());
                sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], { totalTokens }, sessionScope);
                isFinishedFinal = true;
                continueLoop = false;

            } else {
                const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns));
                
                if (result && result.functionCalls && result.functionCalls.length > 0) {
                    const precedingSegments = [];
                    if (result.precedingThoughts && result.precedingThoughts.trim()) {
                        precedingSegments.push({ tone: "thinking", message: result.precedingThoughts.trim(), isThought: true });
                    }
                    if (result.precedingText && result.precedingText.trim() && result.precedingText !== '...') {
                        precedingSegments.push({ tone: "neutral", message: result.precedingText.trim() });
                    }
                    if (precedingSegments.length > 0) {
                        sendChatMessageToUI(precedingSegments, {}, sessionScope);
                    }

                    if (result.precedingThoughts && result.precedingThoughts.trim()) {
                        await sessionScope.addTurn("model", result.precedingThoughts.trim(), true);
                    }

                    const toolCalls = result.functionCalls;
                    toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

                    await sessionScope.addTurn("model", result.precedingText?.trim() || "", false, [], toolCalls);

                    const continueLoopObj = { value: true };
                    for (const call of toolCalls) {
                        await executeSingleTool({
                            call,
                            executedToolCalls,
                            sessionScope,
                            sendChatMessageToUI,
                            continueLoopObj,
                            isNeuro: true
                        });
                        if (!continueLoopObj.value) {
                            continueLoop = false;
                            break;
                        }
                    }
                    if (!continueLoop) break;
                    loopCount++;
                    continue;
                }

                if (result && result.segments) {
                    let actualThoughts = "";
                    let responseText = "";
                    const filteredSegments = result.segments.filter(seg => seg.message !== "...");

                    filteredSegments.forEach(seg => {
                        if (seg.tone === "thinking" || seg.isThought) {
                            actualThoughts += seg.message + "\n";
                        } else {
                            responseText += seg.message + "\n";
                        }
                    });

                    if (actualThoughts.trim()) await sessionScope.addTurn("model", actualThoughts.trim(), true);
                    if (responseText.trim()) await sessionScope.addTurn("model", responseText.trim(), false);

                    totalTokens = result.usage?.total_tokens || estimateSessionTokens(sessionScope.getTurns());
                    if (uiCallback) {
                        uiCallback('bot', filteredSegments, { totalTokens, filename: sessionScope.filename });
                    }
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], { totalTokens }, sessionScope);
                    isFinishedFinal = true;
                }
                continueLoop = false;
            }
        }

        if (!isFinishedFinal) {
            const totalTokens = estimateSessionTokens(sessionScope.getTurns());
            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], { totalTokens }, sessionScope);
        }

        const currentFilename = sessionScope.filename;
        const fallbackTitle = constants.orchestrator?.fallbackSessionTitle || "Untitled Chat";
        
        if (currentFilename && initialTurnsCount === 0) {
            fileManager.readHistorySession(currentFilename).then(async (sessionData) => {
                if (sessionData && (sessionData.title === "New Conversation" || sessionData.title === fallbackTitle)) {
                    log.info("[Orchestrator] Đang sinh tiêu đề tự động ngầm...");
                    try {
                        const turns = sessionScope.getTurns();
                        const userText = textContent;
                        const botText = turns.find(t => t.role === 'model' && !t.isThought)?.text || "";
                        const generatedTitle = await titleGenerator.generateAutoTitle(userText, botText, api);
                        const renameResult = await fileManager.renameHistorySession(currentFilename, generatedTitle);
                        if (renameResult.success) {
                            try {
                                const { BrowserWindow } = require('electron');
                                const win = BrowserWindow.getAllWindows()[0];
                                if (win) {
                                    win.webContents.send('session-renamed', { filename: currentFilename, newTitle: generatedTitle });
                                }
                            } catch (e) {}
                        }
                    } catch (err) {
                        log.warn("[Orchestrator] Sinh tiêu đề tự động nền gặp lỗi:", err);
                    }
                }
            }).catch(() => {});
        }

    } catch (error) {
        log.alert("[Orchestrator] Lỗi xử lý gửi tin nhắn trong vòng lặp chính:", error);
        if (uiCallback) {
            uiCallback('error', error.message || "Hệ thống gặp lỗi kết xuất trong thời gian thực.", { filename: sessionScope.filename });
        }
        sendChatMessageToUI([{ tone: "serious", message: `[ERROR] ${error.message}`, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
    }
}

module.exports = {
    sendMessage
};
