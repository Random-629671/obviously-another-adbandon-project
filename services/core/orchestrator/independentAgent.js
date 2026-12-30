const log = require('../../../utils/core/logger.js');
const agentManager = require('../../swarm/agentManager.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');
const { runToolCallingLoop, createErrorSegment } = require('./toolExecutor.js');

/**
 * Thực thi đặc vụ độc lập theo lệnh /agent <agentName> <query>
 */
async function executeIndependentAgent({
    agentName,
    agentQuery,
    sessionScope,
    api,
    chatMode = "normal",
    sendChatMessageToUI
}) {
    log.info(`[Orchestrator] Khởi chạy đặc vụ độc lập: "${agentName}" cho truy vấn: "${agentQuery}"`);

    const agentConfig = await agentManager.getAgent(agentName);
    const agentSystemPrompt = await agentManager.getAgentSystemPrompt(agentName);

    const turns = sessionScope.getTurns();

    let promptIndex = turns.length - 1;
    for (let i = turns.length - 1; i >= 0; i--) {
        if (turns[i].role === "user") {
            promptIndex = i;
            break;
        }
    }

    const historyTurns = turns.slice(0, promptIndex).filter(t => !t.metadata?.isSwarmInternal);
    const promptTurn = { role: "user", text: agentQuery || "Bắt đầu làm việc." };

    const requestContext = {
        systemInstructionOverride: agentSystemPrompt,
        activeAgentKey: agentName
    };

    try {
        await runToolCallingLoop({
            sessionScope,
            api,
            sendChatMessageToUI,
            getPromptTurns: (loopIndex = 0) => (loopIndex === 0 ? [promptTurn] : null),
            historyTurns,
            maxLoops: 5,
            chatMode: "normal",
            uiType: "text",
            agentConfig,
            autoCommitHooks: true,
            requestContext
        });
    } catch (err) {
        log.alert(`[Orchestrator] Lỗi thực thi đặc vụ độc lập ${agentName}:`, err);
        const errTemplate = projectStringHandler.getString('agentError') || "⚠️ **[Agent Error]** {0}";
        const errText = errTemplate.replace('{0}', err.message || '');

        sendChatMessageToUI([
            createErrorSegment({
                message: errText,
                meta: { agentName, totalTurns: sessionScope.getTurns().length }
            })
        ], {}, sessionScope);

        throw err;
    }
}

module.exports = {
    executeIndependentAgent
};
