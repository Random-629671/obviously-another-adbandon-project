/**
 * services/orchestrator.js
 * Quản lý vòng lặp gọi LLM chính, thực thi công cụ MCP, Rerun và đếm token
 */

const log = require('../utils/logger.js');
const mcpHandler = require('./mcpHandler.js');
const stateManager = require('./stateManager.js');
const fileManager = require('../utils/fileMng.js');
const titleGenerator = require('./titleGenerator.js');
const historyManager = require('./historyManager.js');
const projectStringHandler = require('../utils/projectStringHandler.js');
const path = require('path');
const { nanoid } = require('nanoid');
const projectConstantsHandler = require('../utils/projectConstantsHandler');
const swarmOrchestrator = require('./swarmOrchestrator.js');

function estimateSessionTokens(turns) {
    const constants = projectConstantsHandler.getConstantsSync();
    const charsPerToken = constants.orchestrator?.charsPerToken || 4;

    let totalTokens = 0;
    for (const turn of turns) {
        if (turn.text) {
            totalTokens += Math.ceil(turn.text.length / charsPerToken);
        }
        const attachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        for (const att of attachments) {
            if (att.type === 'text') {
                const textContent = att.text || att.data || '';
                totalTokens += Math.ceil(textContent.length / charsPerToken);
            } else if (att.type === 'image') {
                totalTokens += 258;
            }
        }
    }
    return totalTokens;
}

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

    log.debug(`[Orchestrator] sendMessage parsing role: ${role}, content: ${textContent}, attachments count: ${attachments.length}`);
    
    const initialTurnsCount = sessionScope.getTurns().length;
    await sessionScope.addTurn(role, textContent, false, attachments);

    const state = stateManager.getState();
    const constants = projectConstantsHandler.getConstantsSync();
    const chatMode = state.config.chatMode || constants.defaults?.chatMode || "neuro";

    // Chuyển quyền điều khiển sang SwarmOrchestrator khi phát hiện cú pháp /swarm
    const isSwarm = textContent.trim().toLowerCase().startsWith('/swarm');
    if (isSwarm) {
        let swarmQuery = textContent.trim().slice(6).trim();
        if (!swarmQuery) {
            const usageMsg = projectStringHandler.getString('swarm_usage');
            sendChatMessageToUI([{ tone: "neutral", message: usageMsg }], {}, sessionScope);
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
            } else {
                sendChatMessageToUI([{ tone: "serious", message: `[Swarm Error] ${swarmErr.message}` }], {}, sessionScope);
            }
        }
        return;
    }

    const activeToolsCount = mcpHandler.getTools().length;
    log.info(`[Orchestrator] Dispatching message. Provider: ${state.config.provider}, Chat Mode: ${chatMode}, Available MCP Tools in registry: ${activeToolsCount}`);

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
                sendChatMessageToUI([{ tone: "neutral", message: "...", isChunk: true, isDone: false }], {}, sessionScope);

                const sessionStreamingBuffer = {
                    text: "",
                    thoughts: "",
                    timer: null
                };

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

                const result = await api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                    if (isThought) {
                        accumulatedThoughts += chunk;
                        queueLocalChunk(chunk, true);
                    } else {
                        accumulatedText += chunk;
                        queueLocalChunk(chunk, false);
                    }
                });

                if (sessionStreamingBuffer.timer) clearTimeout(sessionStreamingBuffer.timer);
                flushLocalBuffer();

                if (result && result.segments && !result.functionCalls && accumulatedText.trim() === "" && accumulatedThoughts.trim() === "") {
                    sendChatMessageToUI(result.segments, {}, sessionScope);
                    let errorText = result.segments.map(s => s.message).join("\n");
                    await sessionScope.addTurn("model", errorText, false);
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);
                    continueLoop = false;
                    break;
                }

                if (result && result.functionCalls) {
                    log.info(`[Orchestrator] SUCCESS - Model requested ${result.functionCalls.length} tool calls!`);
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);
                    
                    if (accumulatedThoughts.trim()) {
                        await sessionScope.addTurn("model", accumulatedThoughts.trim(), true);
                    }

                    const toolCalls = result.functionCalls;
                    toolCalls.forEach(tc => {
                        if (!tc.id) tc.id = `call_${nanoid(8)}`;
                    });

                    await sessionScope.addTurn("model", accumulatedText.trim() || "[Calling tool...]", false, [], toolCalls);

                    for (const call of toolCalls) {
                        const toolName = call.name;
                        const args = call.args;
                        const callId = call.id;
                        const argsStr = JSON.stringify(args);

                        const previousCall = executedToolCalls.find(c => c.name === toolName && c.argsStr === argsStr);
                        if (previousCall && previousCall.isError) {
                            log.warn(`[Orchestrator] Detected duplicate failed tool call for '${toolName}' with identical arguments. Breaking loop.`);
                            const warningMsg = projectStringHandler.getString('safeguard_loop_detected', toolName);
                            sendChatMessageToUI([{ tone: "serious", message: warningMsg }], {}, sessionScope);
                            await sessionScope.addTurn("system", warningMsg, false);
                            continueLoop = false;
                            break;
                        }

                        const toolCallMsg = projectStringHandler.getString('mcp_calling', toolName, JSON.stringify(args, null, 2));
                        sendChatMessageToUI([{
                            tone: "mcp-call",
                            message: toolCallMsg,
                            id: callId
                        }], {}, sessionScope);

                        let toolResultStr = "";
                        let isError = false;
                        try {
                            const mcpRes = await mcpHandler.executeTool(toolName, args);
                            
                            // Đánh dấu lỗi nếu MCP response chứa cờ báo lỗi theo tiêu chuẩn MCP
                            if (mcpRes && mcpRes.isError) {
                                isError = true;
                            }

                            if (mcpRes && mcpRes.content) {
                                toolResultStr = mcpRes.content.map(c => c.text || '').join('\n');
                            } else {
                                toolResultStr = JSON.stringify(mcpRes);
                            }
                        } catch (err) {
                            toolResultStr = `Error executing tool: ${err.message}`;
                            isError = true;
                        }

                        executedToolCalls.push({ name: toolName, argsStr, isError });

                        const toolResultMsg = projectStringHandler.getString('mcp_result', toolName, toolResultStr);
                        sendChatMessageToUI([{
                            tone: "mcp-result",
                            message: toolResultMsg,
                            id: callId
                        }], {}, sessionScope);

                        await sessionScope.addTurn("system", toolResultMsg, false, [], null, {
                            id: callId,
                            name: toolName,
                            text: toolResultStr
                        });
                    }
                    if (!continueLoop) break;
                    loopCount++;
                    continue;
                }

                if (accumulatedThoughts.trim()) {
                    await sessionScope.addTurn("model", accumulatedThoughts.trim(), true);
                }
                if (accumulatedText.trim()) {
                    await sessionScope.addTurn("model", accumulatedText.trim(), false);
                }

                totalTokens = estimateSessionTokens(sessionScope.getTurns());
                sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], { totalTokens }, sessionScope);
                continueLoop = false;
            } else {
                const result = await api.sendMessage(promptTurns, historyTurns);
                
                if (result && result.functionCalls) {
                    log.info(`[Orchestrator] SUCCESS - Model (Neuro Mode) requested ${result.functionCalls.length} tool calls!`);
                    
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
                    toolCalls.forEach(tc => {
                        if (!tc.id) tc.id = `call_${nanoid(8)}`;
                    });

                    await sessionScope.addTurn("model", result.precedingText?.trim() || "[Calling tool...]", false, [], toolCalls);

                    for (const call of toolCalls) {
                        const toolName = call.name;
                        const args = call.args;
                        const callId = call.id;
                        const argsStr = JSON.stringify(args);

                        const previousCall = executedToolCalls.find(c => c.name === toolName && c.argsStr === argsStr);
                        if (previousCall && previousCall.isError) {
                            log.warn(`[Orchestrator] Detected duplicate failed tool call for '${toolName}' with identical arguments. Breaking loop.`);
                            const warningMsg = projectStringHandler.getString('safeguard_loop_detected', toolName);
                            sendChatMessageToUI([{ tone: "serious", message: warningMsg }], {}, sessionScope);
                            await sessionScope.addTurn("system", warningMsg, false);
                            continueLoop = false;
                            break;
                        }

                        sendChatMessageToUI([{
                            tone: "mcp-call",
                            message: projectStringHandler.getString('mcp_calling', toolName, JSON.stringify(args, null, 2)),
                            id: callId
                        }], {}, sessionScope);

                        let toolResultStr = "";
                        let isError = false;
                        try {
                            const mcpRes = await mcpHandler.executeTool(toolName, args);

                            // Đánh dấu lỗi nếu MCP response chứa cờ báo lỗi theo tiêu chuẩn MCP
                            if (mcpRes && mcpRes.isError) {
                                isError = true;
                            }

                            if (mcpRes && mcpRes.content) {
                                toolResultStr = mcpRes.content.map(c => c.text || '').join('\n');
                            } else {
                                toolResultStr = JSON.stringify(mcpRes);
                            }
                        } catch (err) {
                            toolResultStr = `Error executing tool: ${err.message}`;
                            isError = true;
                        }

                        executedToolCalls.push({ name: toolName, argsStr, isError });

                        sendChatMessageToUI([{
                            tone: "mcp-result",
                            message: projectStringHandler.getString('mcp_result', toolName, toolResultStr),
                            id: callId
                        }], {}, sessionScope);

                        await sessionScope.addTurn("system", `[Tool ${toolName} returned: ${toolResultStr}]`, false, [], null, {
                            id: callId,
                            name: toolName,
                            text: toolResultStr
                        });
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

                    if (actualThoughts.trim()) {
                        await sessionScope.addTurn("model", actualThoughts.trim(), true);
                    }
                    if (responseText.trim()) {
                        accumulatedText = responseText.trim();
                        await sessionScope.addTurn("model", responseText.trim(), false);
                    }

                    totalTokens = result.usage?.total_tokens || estimateSessionTokens(sessionScope.getTurns());
                    if (uiCallback) {
                        uiCallback('bot', filteredSegments, { totalTokens, filename: sessionScope.filename });
                    }
                }
                continueLoop = false;
            }
        }

        const activePath = fileManager.currentSessionHistoryPath();
        const fallbackTitle = constants.orchestrator?.fallbackSessionTitle || "Untitled Chat";
        
        if (activePath && initialTurnsCount === 0) {
            const currentFilename = path.basename(activePath);
            fileManager.readHistorySession(currentFilename).then(async (sessionData) => {
                if (sessionData && (sessionData.title === "New Conversation" || sessionData.title === fallbackTitle)) {
                    log.info("[Orchestrator] Generating auto-title in background...");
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
                        log.warn("[Orchestrator] Background auto-title generation failed:", err);
                    }
                }
            }).catch(err => {});
        }

    } catch (error) {
        log.alert("[Orchestrator] Error sending message through API with MCP Tool Logic Loop", error);
        if (uiCallback) {
            uiCallback('error', error.message || "Hệ thống gặp lỗi kết xuất trong thời gian thực.", { filename: sessionScope.filename });
        } else {
            sendChatMessageToUI([{ tone: "serious", message: `[ERROR] ${error.message}` }], {}, sessionScope);
        }
    }
}

async function rerunTurn({
    filename,
    turnIndex,
    api,
    sendChatMessageToUI,
    currentSession
}) {
    log.info(`[Orchestrator] Rerunning turn at index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) {
            log.warn("[Orchestrator] Rerun failed: Session data missing.");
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
            log.warn("[Orchestrator] Rerun failed: sanitizedPool is empty.");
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
            sendChatMessageToUI([{ tone: "neutral", message: "...", isChunk: true, isDone: false }], {}, mockSessionScope);

            const streamBuffer = {
                text: "",
                thoughts: "",
                timer: null
            };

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

            await api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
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
            });

            if (streamBuffer.timer) clearTimeout(streamBuffer.timer);
            flushRerunBuffer();

            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, mockSessionScope);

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
            const result = await api.sendMessage(promptTurns, historyTurns);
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
        }

        sessionData.turns.splice(modelTurnIndex);
        sessionData.turns.push(...replacementTurns);

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) {
            throw new Error(res.error || "Ghi dữ tệp tệp tin rerun thất bại.");
        }
        log.info("[Orchestrator] Rerun save sequence finished successfully.");

        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            currentSession.turns = [...sessionData.turns];
        }

    } catch (error) {
        log.alert("[Orchestrator] Error executing rerun logic:", error);
        sendChatMessageToUI([{ tone: "serious", message: "[ERROR] Hệ thống gặp lỗi khi thiết lập nạp lại lịch sử." }], {}, { filename });
    }
}

module.exports = {
    sendMessage,
    rerunTurn,
    estimateSessionTokens
};