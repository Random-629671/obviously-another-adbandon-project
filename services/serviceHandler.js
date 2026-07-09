const stateManager = require('./stateManager.js');
const Session = require('./session.js');
const log = require('../utils/logger.js');
const fileManager = require('../utils/fileMng.js');
const promptGen = require('../data/prompt/promptGen.js');
const path = require('path');
const mcpHandler = require('./mcpHandler.js');

let currentSession = null;
let uiCallback = null;
let api = null;

let streamingBuffer = {
    text: "",
    thoughts: "",
    timer: null
};

function registerUICallback(callback) {
    uiCallback = callback;
}

function sendChatMessageToUI(segments, meta = {}, session = null) {
    if (uiCallback) {
        const enrichedMeta = {
            ...meta,
            filename: session ? session.filename : (currentSession ? currentSession.filename : null)
        };
        uiCallback('bot', segments, enrichedMeta);
    } else {
        log.warn("No UI callback registered.");
    }
}

function flushStreamingBuffer() {
    if (!streamingBuffer.text && !streamingBuffer.thoughts) return;
    
    const segments = [];
    if (streamingBuffer.thoughts) {
        segments.push({ tone: "thinking", message: streamingBuffer.thoughts, isChunk: true, isDone: false, isThought: true });
        streamingBuffer.thoughts = "";
    }
    if (streamingBuffer.text) {
        segments.push({ tone: "neutral", message: streamingBuffer.text, isChunk: true, isDone: false, isThought: false });
        streamingBuffer.text = "";
    }
    
    sendChatMessageToUI(segments);
    streamingBuffer.timer = null;
}

function queueStreamingChunk(chunk, isThought) {
    if (isThought) {
        streamingBuffer.thoughts += chunk;
    } else {
        streamingBuffer.text += chunk;
    }
    
    if (!streamingBuffer.timer) {
        streamingBuffer.timer = setTimeout(flushStreamingBuffer, 30);
    }
}

function getActiveSessionTokenCount() {
    return currentSession ? estimateSessionTokens(currentSession.getTurns()) : 0;
}

async function createNewSession() {
    log.debug("createNewSession called directly");
    currentSession = new Session();
    await currentSession.isInited;
    const filename = path.basename(fileManager.currentSessionHistoryPath());
    currentSession.filename = filename; // Gán filename tương ứng
    log.debug(`createNewSession physically built: ${filename}`);
    return { filename };
}

async function initializeService() {
    await stateManager.loadInitState();
    const state = stateManager.getState();
    const provider = state.config.provider || "gemini";
    log.info(`Initializing generalized service with provider: ${provider}`);

    try {
        await mcpHandler.initialize();
        const mcpTools = mcpHandler.getTools();

        switch (provider) {
            case "gemini":
                const GeminiProvider = require('./apis/gemini.js');
                api = new GeminiProvider();
                break;
            case "openai":
                const OpenAIProvider = require('./apis/openai.js');
                api = new OpenAIProvider();
                break;
            case "nvidia":
                const NvidiaProvider = require('./apis/nvidia.js');
                api = new NvidiaProvider();
                break;
            default:
                log.alert(`Unsupported provider specified: ${provider}`);
                throw new Error(`Unsupported provider: ${provider}`);
        }

        await api.init(state.config, state, mcpTools);
    } catch (error) {
        log.alert("Failed to dynamically initialize api provider with MCP", error);
        throw error;
    }
}


async function generateAutoTitle(userText, botText) {
    const state = stateManager.getState();
    const titleConf = state.config.title_generation || {
        enabled: true,
        provider: "gemini",
        model: "gemini-2.5-flash"
    };
    
    if (!titleConf.enabled) {
        return "Untitled Chat";
    }

    log.debug(`generateAutoTitle invoking auto-title using: ${titleConf.provider} [${titleConf.model}]`);
    try {
        let titleApi;
        if (titleConf.provider === state.config.provider && api) {
            titleApi = api;
        } else {
            switch (titleConf.provider) {
                case "gemini":
                    const GeminiProvider = require('./apis/gemini.js');
                    titleApi = new GeminiProvider();
                    break;
                case "openai":
                    const OpenAIProvider = require('./apis/openai.js');
                    titleApi = new OpenAIProvider();
                    break;
                case "nvidia":
                    const NvidiaProvider = require('./apis/nvidia.js');
                    titleApi = new NvidiaProvider();
                    break;
                default:
                    titleApi = api;
            }
            await titleApi.init(state.config, state, []);
        }

        const payload = [
            {
                role: "user",
                text: `Role: Professional Conversation Title Generator.
Task: Create a highly concise, descriptive title summarizing the start of this conversation.

Rules:
1. Keep it in the exact same language as the conversation (e.g. Vietnamese if the conversation is in Vietnamese, English if English).
2. Respond with ONLY the title.
3. Absolutely NO quotes, NO periods, NO markdown formatting (no asterisks, no hashes, no backticks), NO prefix explanation (do NOT say "Title:", "Here is the title:", etc.).
4. Focus on the core topic or action being discussed.

Conversation:
User: "${userText}"
Assistant: "${botText}"

Title:`
            }
        ];

        const originalChatMode = state.config.chat_mode;
        state.config.chat_mode = "normal";
        
        const response = await titleApi.sendMessage(payload, []);
        
        state.config.chat_mode = originalChatMode;

        let title = "";
        if (response && response.segments) {
            title = response.segments
                .filter(s => !s.isThought && s.tone !== "thinking")
                .map(s => s.message)
                .join(" ")
                .trim();
        } else if (typeof response === "string") {
            title = response;
        }

        if (!title || title.includes("{") || title.trim() === "...") {
            title = "New Conversation";
        }

        title = title.replace(/^(Title|Topic|Subject|Tiêu đề|Chủ đề):\s*/i, "");
        title = title.replace(/^["'`*#\s\[]+|["'`*#\s\]]+$/g, "");

        return title.replace(/["'<>:/\\|?*]/g, "").substring(0, 30).trim();
    } catch (error) {
        log.warn("Failed to generate title with dedicated config, fallback.", error);
        return "Untitled Chat";
    }
}

async function sendMessage(message, isSystem = false) {
    if (!currentSession) {
        currentSession = new Session();
    }
    await currentSession.isInited;

    // Đảm bảo cập nhật filename nếu session chưa được đặt tên
    if (!currentSession.filename && fileManager.currentSessionHistoryPath()) {
        currentSession.filename = path.basename(fileManager.currentSessionHistoryPath());
    }

    // KHÓA CỐ ĐỊNH session làm việc hiện tại vào phạm vi hàm bất đồng bộ
    const sessionScope = currentSession;
    const role = isSystem ? "system" : "user";
    
    let textContent = "";
    let attachments = [];

    if (typeof message === "string") {
        textContent = message;
    } else if (typeof message === "object" && message !== null) {
        textContent = message.message || "";
        attachments = message.attachments || [];
    }

    log.debug(`sendMessage parsing role: ${role}, content: ${textContent}, attachments count: ${attachments.length}`);
    
    const initialTurnsCount = sessionScope.getTurns().length;
    await sessionScope.addTurn(role, textContent, false, attachments);

    const state = stateManager.getState();
    const chatMode = state.config.chat_mode || "neuro";

    const activeToolsCount = mcpHandler.getTools().length;
    log.info(`[Service Handler] Dispatching message. Provider: ${state.config.provider}, Chat Mode: ${chatMode}, Available MCP Tools in registry: ${activeToolsCount}`);

    try {
        let continueLoop = true;
        let loopCount = 0;
        const maxLoops = 5;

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

                const result = await api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                    if (isThought) {
                        accumulatedThoughts += chunk;
                        queueStreamingChunk(chunk, true);
                    } else {
                        accumulatedText += chunk;
                        queueStreamingChunk(chunk, false);
                    }
                });

                if (streamingBuffer.timer) clearTimeout(streamingBuffer.timer);
                flushStreamingBuffer();

                if (result && result.segments && !result.functionCalls && accumulatedText.trim() === "" && accumulatedThoughts.trim() === "") {
                    sendChatMessageToUI(result.segments, {}, sessionScope);
                    let errorText = result.segments.map(s => s.message).join("\n");
                    await sessionScope.addTurn("model", errorText, false);
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);
                    continueLoop = false;
                    break;
                }

                if (result && result.functionCalls) {
                    log.info(`[Service Handler] SUCCESS - NVIDIA NIM Model requested ${result.functionCalls.length} tool calls!`);
                    sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);
                    
                    if (accumulatedThoughts.trim()) {
                        await sessionScope.addTurn("model", accumulatedThoughts.trim(), true);
                    }

                    const toolCalls = result.functionCalls;
                    const nanoid = require('nanoid').nanoid;
                    toolCalls.forEach(tc => {
                        if (!tc.id) tc.id = `call_${nanoid(8)}`;
                    });

                    await sessionScope.addTurn("model", accumulatedText.trim() || "[Calling tool...]", false, [], toolCalls);

                    for (const call of toolCalls) {
                        const toolName = call.name;
                        const args = call.args;
                        const callId = call.id;

                        const toolCallMsg = `🛠️ **Calling MCP Tool:** \`${toolName}\`\n\`\`\`json\n${JSON.stringify(args, null, 2)}\n\`\`\``;
                        sendChatMessageToUI([{
                            tone: "mcp-call",
                            message: toolCallMsg,
                            id: callId
                        }], {}, sessionScope);

                        let toolResultStr = "";
                        try {
                            const mcpRes = await mcpHandler.executeTool(toolName, args);
                            if (mcpRes && mcpRes.content) {
                                toolResultStr = mcpRes.content.map(c => c.text || '').join('\n');
                            } else {
                                toolResultStr = JSON.stringify(mcpRes);
                            }
                        } catch (err) {
                            toolResultStr = `Error executing tool: ${err.message}`;
                        }

                        const toolResultMsg = `📥 **MCP Result for** \`${toolName}\`:\n\`\`\`\n${toolResultStr}\n\`\`\``;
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
                    log.info(`[Service Handler] SUCCESS - Model (Neuro Mode) requested ${result.functionCalls.length} tool calls!`);
                    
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
                    const nanoid = require('nanoid').nanoid;
                    toolCalls.forEach(tc => {
                        if (!tc.id) tc.id = `call_${nanoid(8)}`;
                    });

                    await sessionScope.addTurn("model", result.precedingText?.trim() || "[Calling tool...]", false, [], toolCalls);

                    for (const call of toolCalls) {
                        const toolName = call.name;
                        const args = call.args;
                        const callId = call.id;

                        sendChatMessageToUI([{
                            tone: "mcp-call",
                            message: `🛠️ **Calling MCP Tool:** \`${toolName}\`\n\`\`\`json\n${JSON.stringify(args, null, 2)}\n\`\`\``,
                            id: callId
                        }], {}, sessionScope);

                        let toolResultStr = "";
                        try {
                            const mcpRes = await mcpHandler.executeTool(toolName, args);
                            if (mcpRes && mcpRes.content) {
                                toolResultStr = mcpRes.content.map(c => c.text || '').join('\n');
                            } else {
                                toolResultStr = JSON.stringify(mcpRes);
                            }
                        } catch (err) {
                            toolResultStr = `Error executing tool: ${err.message}`;
                        }

                        sendChatMessageToUI([{
                            tone: "mcp-result",
                            message: `📥 **MCP Result for** \`${toolName}\`:\n\`\`\`\n${toolResultStr}\n\`\`\``,
                            id: callId
                        }], {}, sessionScope);

                        await sessionScope.addTurn("system", `[Tool ${toolName} returned: ${toolResultStr}]`, false, [], null, {
                            id: callId,
                            name: toolName,
                            text: toolResultStr
                        });
                    }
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
        if (activePath && initialTurnsCount === 0) {
            const currentFilename = path.basename(activePath);
            fileManager.readHistorySession(currentFilename).then(async (sessionData) => {
                if (sessionData && (sessionData.title === "New Conversation" || sessionData.title === "Untitled Chat")) {
                    log.info("Generating auto-title in background...");
                    try {
                        const turns = sessionScope.getTurns();
                        const userText = textContent;
                        const botText = turns.find(t => t.role === 'model' && !t.isThought)?.text || "";
                        const generatedTitle = await generateAutoTitle(userText, botText);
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
                        log.warn("Background auto-title generation failed:", err);
                    }
                }
            }).catch(err => {});
        }

    } catch (error) {
        log.alert("Error sending message through API with MCP Tool Logic Loop", error);
        if (uiCallback) {
            uiCallback('error', error.message || "Hệ thống gặp lỗi kết xuất trong thời gian thực.", { filename: sessionScope.filename });
        } else {
            sendChatMessageToUI([{ tone: "serious", message: `[ERROR] ${error.message}` }], {}, sessionScope);
        }
    }
}

function setActiveSession(sessionId, sessionData, filename = null) {
    log.debug(`setActiveSession configured for id: ${sessionId}, filename: ${filename}`);
    currentSession = new Session(sessionId, filename);
    if (sessionData && sessionData.turns) {
        currentSession.turns = sessionData.turns;
    }
}

async function summarizeAndAnalyze() {
    log.info("Running incremental summarization and analysis...");

    const today = fileManager.formatDate();
    let historyLite = await fileManager.readHistoryLite();
    let interestData = await fileManager.readInterestData();
    const allHistory = await fileManager.readFullHistory(today);

    if (!allHistory || allHistory.length === 0) {
        log.info("No chat history available today to summarize.");
        return;
    }

    let dailySegmentsToSummarize = {};
    let overallHasNewSegments = false;

    for (const msg of allHistory) {
        const messageDate = fileManager.formatDate(msg.timestamp);

        const lastUpdatedForMsgDaySummary = historyLite.dailySummaries.find(summary => summary.date === messageDate)?.lastUpdated || new Date(0).toISOString();
        const lastUpdatedForMsgDayInterest = interestData.dailyInterests.find(interest => interest.date === messageDate)?.lastUpdated || new Date(0).toISOString();

        if (new Date(msg.timestamp).getTime() > new Date(lastUpdatedForMsgDaySummary).getTime() ||
            new Date(msg.timestamp).getTime() > new Date(lastUpdatedForMsgDayInterest).getTime()) {
            if (!dailySegmentsToSummarize[messageDate]) {
                dailySegmentsToSummarize[messageDate] = [];
            }
            dailySegmentsToSummarize[messageDate].push(msg);
            overallHasNewSegments = true;
        }
    }

    log.info(`Total raw history messages today: ${allHistory.length}`);
    log.info(`Number of daily segments identified for new summarization: ${Object.keys(dailySegmentsToSummarize).length}`);
    log.info(`Overall new segments detected: ${overallHasNewSegments}`);

    if (!overallHasNewSegments) {
        if (historyLite.overallSummary !== "No past conversations yet.") {
            log.info("No new history segments to process for daily summaries. Updating overall lastUpdated timestamp only.");
            historyLite.overallLastUpdated = new Date().toISOString();
            interestData.overallLastUpdated = new Date().toISOString();
            await fileManager.writeHistoryLite(historyLite);
            await fileManager.writeInterestData(interestData);
        } else {
            log.warn("No history to summarize at all, and no existing summary.");
        }
        return;
    }

    for (const date of Object.keys(dailySegmentsToSummarize).sort()) {
        const messagesForThisDay = dailySegmentsToSummarize[date];
        const currentDayText = messagesForThisDay.map(m => `${m.role}: ${m.text}`).join('\n');

        const dailyPrompt = promptGen.getDailySummarizeAnalyzePrompt(
            historyLite,
            currentDayText
        );

        let hIndex = historyLite.dailySummaries.findIndex(summary => summary.date === date);
        if (hIndex === -1) {
            historyLite.dailySummaries.push({
                date: date,
                summary: "",
                overloop: [],
                lastUpdated: ""
            });
            hIndex = historyLite.dailySummaries.length - 1;
        }

        let iIndex = interestData.dailyInterests.findIndex(interest => interest.date === date);
        if (iIndex === -1) {
            interestData.dailyInterests.push({
                date: date,
                interests: [],
                sentiment: {
                    tone: "",
                    reaction: ""
                },
                improvementRoom: [],
                lastUpdated: ""
            });
            iIndex = interestData.dailyInterests.length - 1;
        }

        try {
            const dailyAnalysis = await api.dailySummary(dailyPrompt);
            
            // PHÒNG THỦ: Tránh gán đè nếu dữ liệu phân tích thu được bị null/rỗng
            if (!dailyAnalysis || typeof dailyAnalysis !== 'object') {
                throw new Error("Phản hồi phân tích hàng ngày trống hoặc không đúng định dạng JSON.");
            }

            historyLite.dailySummaries[hIndex].summary = dailyAnalysis.summary || "No summary generated.";
            historyLite.dailySummaries[hIndex].lastUpdated = new Date().toISOString();
            historyLite.dailySummaries[hIndex].overloop = dailyAnalysis.openloop || dailyAnalysis.overloop || [];

            interestData.dailyInterests[iIndex].interests = dailyAnalysis.interests || [];
            interestData.dailyInterests[iIndex].sentiment = dailyAnalysis.sentiment || { tone: "neutral", reaction: "neutral" };
            interestData.dailyInterests[iIndex].improvementRoom = dailyAnalysis.improvementRoom || [];
            interestData.dailyInterests[iIndex].lastUpdated = new Date().toISOString();
            
            log.info(`Daily summary for ${date} updated.`);
        } catch (error) {
            log.alert(`Error summarizing daily history for ${date}`, error);
        }
    }

    log.info("Consolidating overall summary and interests...");
    const overallSummarizePrompt = promptGen.getOverallSummarizePrompt(
        historyLite,
        interestData
    );

    try {
        const overallAnalysis = await api.overallSummary(overallSummarizePrompt);
        
        // PHÒNG THỦ: Tránh gán đè nếu dữ liệu hợp nhất bị null/rỗng
        if (!overallAnalysis || typeof overallAnalysis !== 'object') {
            throw new Error("Phản hồi tóm tắt hợp nhất trống hoặc không đúng định dạng JSON.");
        }
        
        historyLite.overallSummary = overallAnalysis.overallSummary || "No overall summary generated.";
        historyLite.overallOpenloop = overallAnalysis.overallOpenloop || [];
        historyLite.overallLastUpdated = new Date().toISOString();

        interestData.overallInterests = overallAnalysis.overallInterests || [];
        interestData.overallSentiment = overallAnalysis.overallSentiment || { overall_tone: "neutral", recent_reaction: "neutral" };
        interestData.overallImprovementRoom = overallAnalysis.improvementRoom || [];
        interestData.overallLastUpdated = new Date().toISOString();

        log.info("Overall summary and interests consolidated.");
    } catch (error) {
        log.alert("Error consolidating overall summary and interests", error);
    }

    await fileManager.writeHistoryLite(historyLite);
    await fileManager.writeInterestData(interestData);
    log.info("Incremental summarization and analysis complete. Files saved.");
}

function sanitizeSessionTurns(turns) {
    let result = [];
    let lastNonThoughtRole = null;
    let mutated = false;

    for (const turn of turns) {
        if (turn.role === 'system') {
            result.push(turn);
            continue;
        }

        // Bỏ qua kiểm tra trùng lặp cho các lượt suy nghĩ (isThought) của Model
        if (turn.role === 'model' && turn.isThought) {
            result.push(turn);
            continue; // Không cập nhật lastNonThoughtRole và không tính trùng lặp ở đây
        }

        // Kiểm tra trùng vai trò đối với các lượt hội thoại chính thức (non-thought)
        if (lastNonThoughtRole === turn.role) {
            mutated = true;
            if (turn.role === 'user') {
                result.push({
                    role: 'model',
                    text: '[Removed]',
                    createTime: new Date().toISOString()
                });
            } else {
                result.push({
                    role: 'user',
                    text: '[User message removed]',
                    createTime: new Date().toISOString()
                });
            }
        }

        result.push(turn);
        lastNonThoughtRole = turn.role;
    }
    
    let firstNonSystemIndex = result.findIndex(t => t.role !== 'system');
    if (firstNonSystemIndex !== -1 && result[firstNonSystemIndex].role === 'model') {
        mutated = true;
        result.splice(firstNonSystemIndex, 0, {
            role: 'user',
            text: '[User message removed]',
            createTime: new Date().toISOString()
        });
    }
    return { result, mutated };
}

async function branchSession(filename, turnIndex) {
    log.info(`Branching session: ${filename} up to turn index ${turnIndex}`);
    try {
        const originalData = await fileManager.readHistorySession(filename);
        if (!originalData || !originalData.turns) return { success: false, error: "Session data not found." };

        let branchedTurns = originalData.turns.slice(0, turnIndex + 1);

        const { result: sanitizedTurns } = sanitizeSessionTurns(branchedTurns);

        const newSessionId = require('nanoid').nanoid(16);
        const today = fileManager.formatDate();
        const now = new Date();
        const timeStr = `${now.getHours().toString().padStart(2, '0')}-${now.getMinutes().toString().padStart(2, '0')}-${now.getSeconds().toString().padStart(2, '0')}`;
        const newFilename = `${today}_${timeStr}_${newSessionId}.json`;

        const originalTitle = originalData.title || "New Conversation";
        const newTitle = `Branch of ${originalTitle}`;

        const newStructure = {
            title: newTitle,
            modelParam: originalData.modelParam || {},
            systemInstruction: originalData.systemInstruction || "",
            turns: sanitizedTurns
        };

        const historyPath = path.join(__dirname, '../data/history');
        await require('fs-extra').ensureDir(historyPath);
        await require('fs-extra').writeJson(path.join(historyPath, newFilename), newStructure, { spaces: 2 });

        const indexData = await fileManager.getHistoryIndex();
        indexData.root.unshift(newFilename);
        indexData.titles[newFilename] = newTitle;
        await fileManager.saveHistoryIndex(indexData);

        return { success: true, filename: newFilename };
    } catch (error) {
        log.alert(`Error branching session:`, error);
        return { success: false, error: error.message };
    }
}

async function deleteTurn(filename, turnIndex) {
    log.info(`Deleting turn index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        const targetTurn = sessionData.turns[turnIndex];
        if (!targetTurn) return { success: false, error: "Turn not found." };

        // Nếu xóa khối Bot Response chính thống, dọn sạch toàn bộ Bot Thoughts đi kèm liền kề phía trước
        if (targetTurn.role === 'model' && !targetTurn.isThought) {
            let deleteCount = 1;
            let idx = turnIndex - 1;
            while (idx >= 0 && sessionData.turns[idx].role === 'model' && sessionData.turns[idx].isThought) {
                deleteCount++;
                idx--;
            }
            sessionData.turns.splice(idx + 1, deleteCount);
        } else {
            sessionData.turns.splice(turnIndex, 1);
        }

        const { result: sanitizedTurns } = sanitizeSessionTurns(sessionData.turns);
        sessionData.turns = sanitizedTurns;

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) throw new Error(res.error || "Ghi tệp thất bại.");

        return { success: true };
    } catch (error) {
        log.alert(`Error deleting turn:`, error);
        return { success: false, error: error.message };
    }
}

async function rerunTurn(filename, turnIndex) {
    log.info(`Rerunning turn at index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) {
            log.warn("Rerun failed: Session data missing.");
            return;
        }

        const targetTurn = sessionData.turns[turnIndex];
        if (!targetTurn) return;

        let modelTurnIndex = turnIndex;
        if (targetTurn.role === 'user') {
            modelTurnIndex = turnIndex + 1;
        }

        let historyPool = sessionData.turns.slice(0, modelTurnIndex);
        const { result: sanitizedPool, mutated } = sanitizeSessionTurns(historyPool);
        
        if (sanitizedPool.length === 0) {
            log.warn("Rerun failed: sanitizedPool is empty.");
            return;
        }

        if (mutated) {
            sessionData.turns.splice(0, modelTurnIndex, ...sanitizedPool);
            modelTurnIndex = sanitizedPool.length;
        }

        const promptTurns = [sanitizedPool[sanitizedPool.length - 1]];
        const historyTurns = sanitizedPool.slice(0, sanitizedPool.length - 1);

        const state = stateManager.getState();
        const chatMode = state.config.chat_mode || "neuro";

        let accumulatedText = "";
        let accumulatedThoughts = "";
        let replacementTurns = [];

        if (chatMode === "normal") {
            sendChatMessageToUI([{ tone: "neutral", message: "...", isChunk: true, isDone: false }]);

            await api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                if (isThought) {
                    accumulatedThoughts += chunk;
                    sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }]);
                } else {
                    accumulatedText += chunk;
                    sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }]);
                }
            });

            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }]);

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
                sendChatMessageToUI(result.segments);
            }
        }

        sessionData.turns.splice(modelTurnIndex);
        sessionData.turns.push(...replacementTurns);

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) {
            throw new Error(res.error || "Ghi dữ tệp tệp tin rerun thất bại.");
        }
        log.info("Rerun save sequence finished successfully.");

        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            currentSession.turns = [...sessionData.turns];
        }

    } catch (error) {
        log.alert("Error executing rerun logic inside serviceHandler:", error);
        sendChatMessageToUI([{ tone: "serious", message: "[ERROR] Hệ thống gặp lỗi khi thiết lập nạp lại lịch sử." }]);
    }
}

async function editTurn(filename, turnIndex, newText) {
    log.info(`Editing turn index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        sessionData.turns[turnIndex].text = newText;

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) throw new Error(res.error || "Lưu chỉnh sửa thất bại.");

        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            const currentTurns = currentSession.getTurns();
            if (currentTurns[turnIndex]) {
                currentTurns[turnIndex].text = newText;
            }
        }

        return { success: true };
    } catch (error) {
        log.alert(`Error editing turn:`, error);
        return { success: false, error: error.message };
    }
}

function estimateSessionTokens(turns) {
    let totalTokens = 0;
    for (const turn of turns) {
        if (turn.text) {
            totalTokens += Math.ceil(turn.text.length / 4);
        }
        const attachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        for (const att of attachments) {
            if (att.type === 'text' && att.data) {
                totalTokens += Math.ceil(att.data.length / 4);
            } else if (att.type === 'image') {
                totalTokens += 258;
            }
        }
    }
    return totalTokens;
}

module.exports = {
    initializeService,
    sendMessage,
    summarizeAndAnalyze,
    registerUICallback,
    setActiveSession,
    createNewSession,
    deleteTurn,
    branchSession,
    rerunTurn,
    editTurn,
    getActiveSessionTokenCount
};