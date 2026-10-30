const log = require('../../../utils/core/logger.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');
const swarmOrchestrator = require('../../swarm/swarmOrchestrator.js');
const { executeIndependentAgent } = require('./independentAgent.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');
const { createTextSegment, createErrorSegment } = require('./segmentFactory.js');
const { extractCleanPrompt } = require('./promptCleaner.js');

/**
 * Phân tích và điều phối các lệnh đặc biệt (/swarm, /agent)
 */
async function preprocessAndDispatch({
    textContent,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI,
    uiCallback = null
}) {
    const trimmedText = textContent.trim();
    const lowerText = trimmedText.toLowerCase();

    // 1. Phân phối và xử lý Luồng Agent Swarm
    if (lowerText.startsWith('/swarm')) {
        let swarmQuery = trimmedText.slice(6).trim();
        if (!swarmQuery) {
            const usageMsg = projectStringHandler.getString('swarmUsage') || "Cú pháp: /swarm <yêu cầu>";
            await sessionScope.addTurn("model", usageMsg, false, [], null, null, { type: "info" });
            await sessionScope.flushImmediately();

            sendChatMessageToUI([
                createTextSegment({ content: usageMsg, isDone: true, isFinal: true, meta: { totalTurns: sessionScope.getTurns().length } })
            ], {}, sessionScope);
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
            const errText = projectStringHandler.getString('swarmError', swarmErr.message) || `[Swarm Error] ${swarmErr.message}`;
            
            await sessionScope.addTurn("model", errText, false, [], null, null, { isError: true, type: "error" });
            await sessionScope.flushImmediately();

            if (uiCallback) {
                uiCallback('error', errText, { filename: sessionScope.filename });
            }
            sendChatMessageToUI([
                createErrorSegment({ message: errText, meta: { totalTurns: sessionScope.getTurns().length } })
            ], {}, sessionScope);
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
            const usageMsg = projectStringHandler.getString('agentUsage') || "[System] Cú pháp: /agent <agentname> <yêu cầu>";
            await sessionScope.addTurn("model", usageMsg, false, [], null, null, { type: "info" });
            await sessionScope.flushImmediately();

            sendChatMessageToUI([
                createTextSegment({ content: usageMsg, isDone: true, isFinal: true, meta: { totalTurns: sessionScope.getTurns().length } })
            ], {}, sessionScope);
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
            const errText = projectStringHandler.getString('agentError', agentErr.message) || `[Agent Error] ${agentErr.message}`;
            
            await sessionScope.addTurn("model", errText, false, [], null, null, { isError: true, type: "error", agentName });
            await sessionScope.flushImmediately();

            if (uiCallback) {
                uiCallback('error', errText, { filename: sessionScope.filename });
            }
            sendChatMessageToUI([
                createErrorSegment({ message: errText, meta: { agentName, isError: true, totalTurns: sessionScope.getTurns().length } })
            ], {}, sessionScope);
        }
        return true;
    }

    return false;
}

module.exports = {
    extractCleanPrompt,
    preprocessAndDispatch
};