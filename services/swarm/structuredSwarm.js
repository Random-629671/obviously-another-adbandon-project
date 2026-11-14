const log = require('../../utils/core/logger.js');
const agentManager = require('./agentManager.js');
const { runToolCallingLoop } = require('../core/orchestrator/toolExecutor.js');
const { buildPromptTurnsFromSlice } = require('./swarmTurnBuilder.js');
const { getSwarmStepPrompt, getSwarmConsolidatorReportPrompt } = require('../../data/prompt/promptPart/swarmPrompts.js');
const { createEnvelope } = require('../../utils/core/contracts/envelopeContract.js');

/**
 * Thực thi Swarm theo kịch bản tuyến tính từng bước
 */
async function executeStructuredSwarm({
    flowConfig,
    swarmQueryCleaned,
    sessionScope,
    api,
    sendChatMessageToUI,
    isSessionActive,
    historyTurns,
    abortSignal
}) {
    const steps = flowConfig.steps || [];
    const subAgentResponses = [];

    const isStepActive = () => isSessionActive() && !abortSignal?.aborted;

    for (let i = 0; i < steps.length; i++) {
        if (!isStepActive()) return;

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
            activeAgentKey: step.agent,
            abortSignal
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
            isSessionActive: isStepActive,
            requestContext
        });

        if (!isStepActive()) return;

        sendChatMessageToUI([
            createEnvelope({
                type: 'swarm_step',
                content: '',
                tone: 'neutral',
                meta: {
                    isStepDone: true,
                    agentName: agentConfig.name,
                    agentKey: agentBoxKey
                }
            })
        ], {}, sessionScope);

        const agentOutput = stepResult.finalResponseText || stepResult.lastStepText || stepResult.accumulatedText || "";
        let cleanAgentText = agentOutput.replace(/\[Calling tool\.\.\.\]/g, "").trim();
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

    if (!isStepActive()) return;

    const mainAgentKey = flowConfig.main_agent || "manager";
    const mainAgentConfig = await agentManager.getAgent(mainAgentKey);
    const mainAgentPrompt = await agentManager.getAgentSystemPrompt(mainAgentKey);

    const finalPrompt = getSwarmConsolidatorReportPrompt(mainAgentConfig, swarmQueryCleaned, subAgentResponses);

    const mainAgentBoxKey = `${mainAgentKey}_${steps.length}`;
    const managerSwarmMetadata = {
        isSwarmInternal: true,
        agentName: mainAgentConfig.name || "Manager Agent",
        agentKey: mainAgentBoxKey
    };

    const mainRequestContext = {
        systemInstructionOverride: mainAgentPrompt,
        activeAgentKey: mainAgentKey,
        abortSignal
    };

    const mainInitialTurnsCount = sessionScope.getTurns().length;
    const getMainPromptTurns = () => buildPromptTurnsFromSlice(
        sessionScope.getTurns(),
        mainInitialTurnsCount,
        finalPrompt
    );

    const managerResult = await runToolCallingLoop({
        sessionScope,
        api,
        sendChatMessageToUI,
        getPromptTurns: getMainPromptTurns,
        historyTurns,
        maxLoops: 5,
        chatMode: "normal",
        swarmMetadata: managerSwarmMetadata,
        uiType: "swarm_step",
        agentConfig: mainAgentConfig,
        autoCommitHooks: true,
        isSessionActive: isStepActive,
        requestContext: mainRequestContext
    });

    if (!isStepActive()) return;

    sendChatMessageToUI([
        createEnvelope({
            type: 'swarm_step',
            content: '',
            tone: 'neutral',
            meta: {
                isStepDone: true,
                agentName: mainAgentConfig.name || "Manager Agent",
                agentKey: mainAgentBoxKey
            }
        })
    ], {}, sessionScope);

    const targetConsolidated = managerResult?.finalResponseText || managerResult?.lastStepText || managerResult?.accumulatedText || "";
    let consolidatedText = targetConsolidated.replace(/\[Calling tool\.\.\.\]/g, "").trim();

    if (!consolidatedText && managerResult?.toolOutputsSummary?.length > 0) {
        consolidatedText = `Đã hoàn thành các thao tác:\n- ` + managerResult.toolOutputsSummary.join("\n- ");
    }
    if (!consolidatedText) {
        consolidatedText = "Đã hoàn thành quy trình Swarm và tổng hợp kết quả.";
    }

    sendChatMessageToUI([
        createEnvelope({
            type: 'text',
            content: consolidatedText,
            tone: 'neutral',
            meta: {
                sender: 'bot',
                isSwarmInternal: false
            }
        })
    ], {}, sessionScope);

    await sessionScope.addTurn("model", consolidatedText, false, [], null, null, {
        isSwarmInternal: false,
        agentName: mainAgentConfig.name || "Manager Agent",
        type: "text"
    });

    if (typeof sessionScope.flushImmediately === 'function') {
        sessionScope.flushImmediately();
    }
}

module.exports = {
    executeStructuredSwarm
};
