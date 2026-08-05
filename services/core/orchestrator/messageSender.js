const { nanoid } = require('nanoid');
const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const fileManager = require('../../../utils/core/fileMng.js');
const titleGenerator = require('../titleGenerator.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler');
const rateLimiter = require('../../../utils/core/rateLimiter.js');
const codingManager = require('../../coding/codingManager.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');
const { executeSingleTool } = require('./toolExecutor.js');

async function sendMessage({
    sessionScope,
    api,
    uiCallback,
    sendChatMessageToUI,
    textContent,
    initialTurnsCount
}) {
    // Kích hoạt điểm hook tự động commit các thay đổi unstaged hiện tại của người dùng
    await codingManager.preSendHook();

    const state = stateManager.getState();
    const constants = projectConstantsHandler.getConstantsSync();
    
    // Đảm bảo "normal" là chế độ hoạt động mặc định và vững chắc nhất của hệ thống
    const chatMode = state.config.chatMode || constants.defaults?.chatMode || "normal";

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
                        segments.push({
                            type: "thought",
                            content: sessionStreamingBuffer.thoughts,
                            isChunk: true,
                            isDone: false,
                            meta: {}
                        });
                        sessionStreamingBuffer.thoughts = "";
                    }
                    if (sessionStreamingBuffer.text) {
                        segments.push({
                            type: "text",
                            content: sessionStreamingBuffer.text,
                            isChunk: true,
                            isDone: false,
                            meta: {}
                        });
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
                    const standardSegments = result.segments.map(seg => ({
                        type: (seg.tone === "thinking" || seg.isThought) ? "thought" : "text",
                        content: seg.message,
                        isChunk: true,
                        isDone: true,
                        meta: {}
                    }));
                    sendChatMessageToUI(standardSegments, {}, sessionScope);
                    let errorText = result.segments.map(s => s.message).join("\n");
                    await sessionScope.addTurn("model", errorText, false);
                    sendChatMessageToUI([{ type: "text", content: "", isChunk: true, isDone: true, isFinal: true, meta: {} }], {}, sessionScope);
                    isFinishedFinal = true;
                    continueLoop = false;
                    break;
                }

                if (result && result.functionCalls && result.functionCalls.length > 0) {
                    sendChatMessageToUI([{ type: "text", content: "", isChunk: true, isDone: true, isFinal: false, meta: {} }], {}, sessionScope);
                    
                    if (accumulatedThoughts.trim()) {
                        await sessionScope.addTurn("model", accumulatedThoughts.trim(), true);
                    }

                    const toolCalls = result.functionCalls;
                    toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

                    // Ghi nhận lượt văn bản thô (kèm tool calls) trước khi bắt đầu thực thi công cụ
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

                        // Tự động sao lưu commit nếu là các hoạt động ghi sửa đổi workspace của Agent
                        if (call.name === 'write_workspace_file' || call.name === 'patch_workspace_file') {
                            const relPath = call.args?.relative_path || 'unknown';
                            await codingManager.postAgentWriteHook(call.name, relPath);
                        }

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
                sendChatMessageToUI([{ type: "text", content: "", isChunk: true, isDone: true, isFinal: true, meta: { totalTokens } }], { totalTokens }, sessionScope);
                isFinishedFinal = true;
                continueLoop = false;

            } else {
                // Chế độ "neuro" (non-streaming để parse JSON Companion toàn vẹn và an toàn)
                const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns));
                
                if (result && result.functionCalls && result.functionCalls.length > 0) {
                    const precedingSegments = [];
                    if (result.precedingThoughts && result.precedingThoughts.trim()) {
                        precedingSegments.push({
                            type: "thought",
                            content: result.precedingThoughts.trim(),
                            meta: {}
                        });
                    }
                    if (result.precedingText && result.precedingText.trim() && result.precedingText !== '...') {
                        precedingSegments.push({
                            type: "text",
                            content: result.precedingText.trim(),
                            meta: {}
                        });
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

                        // Tự động sao lưu commit nếu là các hoạt động ghi sửa đổi workspace của Agent
                        if (call.name === 'write_workspace_file' || call.name === 'patch_workspace_file') {
                            const relPath = call.args?.relative_path || 'unknown';
                            await codingManager.postAgentWriteHook(call.name, relPath);
                        }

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

                    const standardSegments = filteredSegments.map(seg => ({
                        type: (seg.tone === "thinking" || seg.isThought) ? "thought" : "text",
                        content: seg.message,
                        meta: {}
                    }));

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
                        uiCallback('bot', standardSegments, { totalTokens, filename: sessionScope.filename });
                    }
                    sendChatMessageToUI([{ type: "text", content: "", isChunk: true, isDone: true, isFinal: true, meta: { totalTokens } }], { totalTokens }, sessionScope);
                    isFinishedFinal = true;
                }
                continueLoop = false;
            }
        }

        if (!isFinishedFinal) {
            const totalTokens = estimateSessionTokens(sessionScope.getTurns());
            sendChatMessageToUI([{ type: "text", content: "", isChunk: true, isDone: true, isFinal: true, meta: { totalTokens } }], { totalTokens }, sessionScope);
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
        
        const errorText = error.message || "Hệ thống gặp lỗi kết xuất trong thời gian thực.";
        if (sessionScope) {
            await sessionScope.addTurn("model", errorText, false);
            await sessionScope.flushImmediately(); // Đồng bộ ngay lập tức xuống đĩa cứng để khớp Index
        }

        if (uiCallback) {
            uiCallback('error', errorText, { filename: sessionScope?.filename });
        }
        sendChatMessageToUI([{ type: "error", content: errorText, isChunk: true, isDone: true, isFinal: true, meta: {} }], {}, sessionScope);
    }
}

module.exports = {
    sendMessage
};