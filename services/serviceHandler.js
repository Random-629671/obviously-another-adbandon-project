const stateManager = require('./stateManager.js');
const Session = require('./session.js');
const log = require('../utils/logger.js');
const functionHandler = require('../externalFunction/functionHandler.js');
const fileManager = require('../utils/fileMng.js');
const promptGen = require('../data/prompt/promptGen.js');

let currentSession = null;
let uiCallback = null;
let api = null;

function registerUICallback(callback) {
    uiCallback = callback;
}

function sendChatMessageToUI(segments) {
    if (uiCallback) {
        uiCallback('bot', segments);
    } else {
        log.warn("No UI callback registered.");
    }
}

async function initializeService() {
    await stateManager.loadInitState();
    const state = stateManager.getState();
    const provider = state.config.provider || "gemini";
    log.info(`Initializing generalized service with provider: ${provider}`);

    try {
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

        await api.init(state.config, state, state.functionList);
        functionHandler.sendMessageCallback(sendMessage);
    } catch (error) {
        log.alert("Failed to dynamically initialize api provider", error);
        throw error;
    }
}

async function sendMessage(message, isSystem = false) {
    if (!currentSession) currentSession = new Session();

    const role = isSystem ? "system" : "user";
    const textContent = typeof message === "string" ? message : (message.message || "");
    
    let attachment = {};
    if (typeof message === 'object' && message !== null && message.attachment) {
        attachment = message.attachment;
    }

    await currentSession.addTurn(role, textContent, false, attachment);

    const turns = currentSession.getTurns();

    let lastModelIndex = -1;
    for (let i = turns.length - 2; i >= 0; i--) {
        if (turns[i].role === "model") {
            lastModelIndex = i;
            break;
        }
    }

    const historyTurns = turns.slice(0, lastModelIndex + 1);
    const promptTurns = turns.slice(lastModelIndex + 1);

    const state = stateManager.getState();
    const chatMode = state.config.chat_mode || "neuro";

    try {
        if (chatMode === "normal") {
            sendChatMessageToUI([{ tone: "neutral", message: "...", isChunk: true, isDone: false }]);

            let accumulatedText = "";
            let accumulatedThoughts = "";

            // Lắng nghe stream có bóc tách suy nghĩ tự động từ Provider
            await api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                if (isThought) {
                    accumulatedThoughts += chunk;
                    // Stream suy nghĩ lên UI
                    sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }]);
                } else {
                    accumulatedText += chunk;
                    // Stream câu trả lời lên UI
                    sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }]);
                }
            });

            // Gửi tín hiệu đóng kết nối stream
            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }]);

            // Lưu trữ riêng biệt lượt chat suy nghĩ & câu trả lời vào file lịch sử phiên chat một cách chuẩn chỉ
            if (accumulatedThoughts.trim()) {
                await currentSession.addTurn("model", accumulatedThoughts.trim(), true);
            }
            if (accumulatedText.trim()) {
                await currentSession.addTurn("model", accumulatedText.trim(), false);
            }
        } else {
            // Chế độ Neuro Mode gốc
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
                    await currentSession.addTurn("model", actualThoughts.trim(), true);
                }
                if (responseText.trim()) {
                    await currentSession.addTurn("model", responseText.trim(), false);
                }

                sendChatMessageToUI(result.segments);

                if (result.functionCalls) {
                    for (const func of result.functionCalls) {
                        const argVal = Array.isArray(func.args) ? JSON.stringify(func.args) : func.args;
                        functionHandler.exec(func.name, argVal);
                    }
                }
            }
        }
    } catch (error) {
        log.alert("Error sending message through API", error);
        sendChatMessageToUI([{ tone: "serious", message: "Hệ thống gặp lỗi kết xuất trong thời gian thực." }]);
    }
}

function setActiveSession(sessionId, sessionData, filename = null) {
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
    
    const lastUpdatedForThisDaySummary = historyLite.dailySummaries.find(summary => summary.date == today)?.lastUpdated || new Date(0).toISOString();
    const lastUpdatedForThisDayInterest = interestData.dailyInterests.find(interest => interest.date == today)?.lastUpdated || new Date(0).toISOString();

    for (const msg of allHistory) {
        const messageDate = fileManager.formatDate(msg.timestamp);

        if (new Date(msg.timestamp).getTime() > new Date(lastUpdatedForThisDaySummary).getTime() ||
            new Date(msg.timestamp).getTime() > new Date(lastUpdatedForThisDayInterest).getTime()) {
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

            historyLite.dailySummaries[hIndex].summary = dailyAnalysis.summary;
            historyLite.dailySummaries[hIndex].lastUpdated = new Date().toISOString();
            historyLite.dailySummaries[hIndex].overloop = dailyAnalysis.openloop || dailyAnalysis.overloop || [];

            interestData.dailyInterests[iIndex].interests = dailyAnalysis.interests || [];
            interestData.dailyInterests[iIndex].sentiment = dailyAnalysis.sentiment || { tone: "", reaction: "" };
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
        
        historyLite.overallSummary = overallAnalysis.overallSummary;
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

module.exports = {
    initializeService,
    sendMessage,
    summarizeAndAnalyze,
    registerUICallback,
    setActiveSession
};