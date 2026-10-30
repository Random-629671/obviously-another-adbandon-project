const log = require('../../utils/core/logger.js');
const agentManager = require('./agentManager.js');
const { runToolCallingLoop } = require('../core/orchestrator/toolExecutor.js');
const { buildPromptTurnsFromSlice } = require('./swarmTurnBuilder.js');
const { getSwarmStepPrompt, getSwarmConsolidatorReportPrompt } = require('../../data/prompt/promptPart/swarmPrompts.js');

async function executeStructuredSwarm({
    flowConfig,
    swarmQueryCleaned,
    sessionScope,
    api,
    sendChatMessageToUI,
    isSessionActive,
    historyTurns
}) {
    const steps = flowConfig.steps || [];
    const subAgentResponses = [];

    for (let i = 0; i < steps.length; i++) {
        if (!isSessionActive()) return;

        const step = steps[i];
        const agentConfig = await agentManager.getAgent(step.agent);
        const agentPrompt = await agentManager.getAgentSystemPrompt(step.agent);

        const promptText = getSwarmStepPrompt(agentConfig, swarmQueryCleaned, subAgentResponses);

        const agentBoxKey = `${step.agent}_${i}`;
        const swarmMetadata = {
            isSwarmInternal: true,
            agentName: agentConfig.name,
            agentKey: agentBoxKey
        };

        const requestContext = {
            systemInstructionOverride: agentPrompt,
            activeAgentKey: step.agent
        };

        const stepInitialTurnsCount = sessionScope.getTurns().length;
        const getStepPromptTurns = () => buildPromptTurnsFromSlice(
            sessionScope.getTurns(),
            stepInitialTurnsCount,
            promptText
        );

        const stepResult = await runToolCallingLoop({
            sessionScope,
            api,
            sendChatMessageToUI,
            getPromptTurns: getStepPromptTurns,
            historyTurns,
            maxLoops: 5,
            chatMode: "normal",
            swarmMetadata,
            uiType: "swarm_step",
            agentConfig,
            autoCommitHooks: true,
            isSessionActive,
            requestContext
        });

        if (!isSessionActive()) return;

        let cleanAgentText = (stepResult.accumulatedText || "").replace(/\[Calling tool\.\.\.\]/g, "").trim();
        if (!cleanAgentText && stepResult.toolOutputsSummary?.length > 0) {
            cleanAgentText = `Đã thực thi các công cụ:\n- ` + stepResult.toolOutputsSummary.join("\n- ");
        } else if (stepResult.toolOutputsSummary?.length > 0) {
            cleanAgentText += `\n\n(Thao tác công cụ thực hiện: ${stepResult.toolOutputsSummary.join("; ")})`;
        }

        subAgentResponses.push({
            name: agentConfig.name,
            agentKey: step.agent,
            text: cleanAgentText || "Hoàn thành công việc được giao."
        });
    }

    if (!isSessionActive()) return;

    const mainAgentKey = flowConfig.main_agent || "manager";
    const mainAgentConfig = await agentManager.getAgent(mainAgentKey);
    const mainAgentPrompt = await agentManager.getAgentSystemPrompt(mainAgentKey);

    const finalPrompt = getSwarmConsolidatorReportPrompt(mainAgentConfig, swarmQueryCleaned, subAgentResponses);

    const mainRequestContext = {
        systemInstructionOverride: mainAgentPrompt,
        activeAgentKey: mainAgentKey
    };

    const mainInitialTurnsCount = sessionScope.getTurns().length;
    const getMainPromptTurns = () => buildPromptTurnsFromSlice(
        sessionScope.getTurns(),
        mainInitialTurnsCount,
        finalPrompt
    );

    // Main Agent/Manager chạy không gắn isSwarmInternal để lưu thành Turn chính thức
    await runToolCallingLoop({
        sessionScope,
        api,
        sendChatMessageToUI,
        getPromptTurns: getMainPromptTurns,
        historyTurns,
        maxLoops: 5,
        chatMode: "normal",
        uiType: "text",
        agentConfig: mainAgentConfig,
        autoCommitHooks: true,
        isSessionActive,
        requestContext: mainRequestContext
    });
}

module.exports = {
    executeStructuredSwarm
};