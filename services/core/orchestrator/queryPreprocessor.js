const log = require('../../../utils/core/logger.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');
const swarmOrchestrator = require('../../swarm/swarmOrchestrator.js');
const { executeIndependentAgent } = require('./independentAgent.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');

/**
 * Phân tích và điều phối các lệnh đặc biệt (/swarm, /agent)
 * Trả về true nếu tin nhắn đã được xử lý bằng lệnh, ngược lại trả về false để tiếp tục luồng chat thông thường
 */
async function preprocessAndDispatch({
    textContent,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI,
    uiCallback
}) {
    const trimmedText = textContent.trim();
    const lowerText = trimmedText.toLowerCase();

    // 1. Phân phối và xử lý Luồng Agent Swarm
    if (lowerText.startsWith('/swarm')) {
        let swarmQuery = trimmedText.slice(6).trim();
        if (!swarmQuery) {
            const usageMsg = projectStringHandler.getString('swarmUsage') || "Cú pháp: /swarm <yêu cầu>";
            sendChatMessageToUI([{ tone: "neutral", message: usageMsg, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
            await sessionScope.addTurn("model", usageMsg, false);
            return true;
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
            log.alert("[QueryPreprocessor] Swarm execution failed:", swarmErr);
            if (uiCallback) {
                uiCallback('error', `[Swarm Error] ${swarmErr.message}`, { filename: sessionScope.filename });
            }
            sendChatMessageToUI([{ tone: "serious", message: `[Swarm Error] ${swarmErr.message}`, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
        }
        return true;
    }

    // 2. Phân phối và xử lý Luồng Đặc vụ Độc lập (/agent)
    if (lowerText.startsWith('/agent')) {
        let agentContent = trimmedText.slice(6).trim();
        let spaceIdx = agentContent.indexOf(' ');
        let agentName = spaceIdx === -1 ? agentContent : agentContent.slice(0, spaceIdx).trim();
        let agentQuery = spaceIdx === -1 ? "" : agentContent.slice(spaceIdx).trim();

        if (!agentName) {
            const usageMsg = "[System] Cú pháp: /agent <agentname> <yêu cầu>";
            sendChatMessageToUI([{ tone: "neutral", message: usageMsg, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
            await sessionScope.addTurn("model", usageMsg, false);
            return true;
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
            log.alert(`[QueryPreprocessor] Agent ${agentName} execution failed:`, agentErr);
            sendChatMessageToUI([{ tone: "serious", message: `[Agent Error] ${agentErr.message}`, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
        }
        return true;
    }

    return false;
}

module.exports = {
    preprocessAndDispatch
};