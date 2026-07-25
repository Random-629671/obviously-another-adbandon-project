const log = require('../../../utils/core/logger.js');
const stateManager = require('../../session/stateManager.js');
const rateLimiter = require('../../../utils/core/rateLimiter.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');

async function executeIndependentAgent({
    agentName,
    agentQuery,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI
}) {
    const agentManager = require('../../swarm/agentManager.js');

    log.info(`[Orchestrator] Khởi chạy đặc vụ độc lập: "${agentName}" cho truy vấn: "${agentQuery}"`);

    const agentSystemPrompt = await agentManager.getAgentSystemPrompt(agentName);
    const state = stateManager.getState();
    const originalSystem = state.config.overrideSystemInstruction;
    state.config.overrideSystemInstruction = agentSystemPrompt;

    const turns = sessionScope.getTurns();
    const lastModelIndex = turns.length - 2;
    const historyTurns = turns.slice(0, lastModelIndex + 1);
    const promptTurn = { role: "user", text: agentQuery || "Bắt đầu làm việc." };

    try {
        let agentResponse = "";

        await rateLimiter.schedule(() => api.sendMessage([promptTurn], historyTurns, (chunk) => {
            agentResponse += chunk;
            sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }], {}, sessionScope);
        }));

        await sessionScope.addTurn("model", agentResponse, false);

        const totalTokens = estimateSessionTokens(sessionScope.getTurns());
        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], { totalTokens }, sessionScope);
    } catch (err) {
        log.alert(`[Orchestrator] Lỗi thực thi đặc vụ độc lập ${agentName}:`, err);
        sendChatMessageToUI([{ tone: "serious", message: `[Agent Error] ${err.message}`, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
        throw err;
    } finally {
        state.config.overrideSystemInstruction = originalSystem;
    }
}

module.exports = {
    executeIndependentAgent
};
