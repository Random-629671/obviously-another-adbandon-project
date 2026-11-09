const log = require('../../utils/core/logger.js');
const agentManager = require('./agentManager.js');
const { runToolCallingLoop } = require('../core/orchestrator/toolExecutor.js');
const { mapTurnsToPromptFormat } = require('./swarmTurnBuilder.js');

/**
 * Điều phối vòng lặp thảo luận tự do giữa các đặc vụ cho đến khi đồng thuận
 */
async function executeUnstructuredSwarm({
    flowConfig,
    swarmQueryCleaned,
    sessionScope,
    api,
    sendChatMessageToUI,
    isSessionActive,
    historyTurns,
    abortSignal
}) {
    const agents = flowConfig.agents || [];
    const discussionHistory = [
        { role: "user", text: swarmQueryCleaned, agentName: "User", agentKey: "user" }
    ];

    let round = 0;
    const maxRounds = 4;
    let consensusReached = false;
    const consensusKeyword = flowConfig.consensus_keyword || "CONSENSUS_REACHED";
    const cleanHistoryTurns = historyTurns.filter(t => !t.metadata?.isSwarmInternal);

    const isDiscussionActive = () => isSessionActive() && !abortSignal?.aborted;

    while (!consensusReached && round < maxRounds) {
        log.info(`[SwarmOrchestrator] Bắt đầu thảo luận tự do vòng ${round + 1}`);
        for (const agentKey of agents) {
            if (consensusReached || !isDiscussionActive()) break;

            const agentConfig = await agentManager.getAgent(agentKey);
            const agentPrompt = await agentManager.getAgentSystemPrompt(agentKey);

            const dynamicPrompt = agentPrompt +
                `\n\nBạn đang thảo luận tự do với các đặc vụ khác. Khi cả nhóm đã thống nhất và đạt được giải pháp kỹ thuật cuối cùng tối ưu, hãy viết chữ '${consensusKeyword}' ở cuối tin nhắn của bạn để báo hiệu kết thúc cuộc thảo luận.`;

            const agentBoxKey = `${agentKey}_round_${round}`;
            const swarmMetadata = {
                isSwarmInternal: true,
                agentName: `${agentConfig.name} (Vòng ${round + 1})`,
                agentKey: agentBoxKey
            };

            const requestContext = {
                systemInstructionOverride: dynamicPrompt,
                activeAgentKey: agentKey,
                abortSignal
            };

            const agentStepInitialTurnsCount = sessionScope.getTurns().length;

            const getAgentPromptTurns = () => {
                const promptTurns = [];
                discussionHistory.forEach(turn => {
                    if (turn.agentKey === agentKey) {
                        promptTurns.push({ role: "model", text: turn.text });
                    } else {
                        promptTurns.push({ role: "user", text: `[${turn.agentName}]: ${turn.text}` });
                    }
                });

                if (promptTurns.length > 0 && promptTurns[promptTurns.length - 1].role === "model") {
                    promptTurns.push({ role: "user", text: "Hãy tiếp tục đưa ra nhận định của bạn." });
                }

                const currentTurns = sessionScope.getTurns();
                const stepTurns = currentTurns.slice(agentStepInitialTurnsCount);
                promptTurns.push(...mapTurnsToPromptFormat(stepTurns));
                return promptTurns;
            };

            const agentResult = await runToolCallingLoop({
                sessionScope,
                api,
                sendChatMessageToUI,
                getPromptTurns: getAgentPromptTurns,
                historyTurns: cleanHistoryTurns,
                maxLoops: 5,
                chatMode: "normal",
                swarmMetadata,
                uiType: "swarm_step",
                agentConfig,
                autoCommitHooks: true,
                isSessionActive: isDiscussionActive,
                requestContext
            });

            if (!isDiscussionActive()) return;

            const fullAgentText = agentResult.accumulatedText || "";

            discussionHistory.push({
                role: "model",
                text: fullAgentText.replace(/\[Calling tool\.\.\.\]/g, "").trim(),
                agentName: agentConfig.name,
                agentKey: agentKey
            });

            if (fullAgentText.includes(consensusKeyword)) {
                log.info(`[SwarmOrchestrator] Cuộc thảo luận đạt được sự đồng thuận từ đặc vụ ${agentConfig.name}!`);
                consensusReached = true;
            }
        }
        round++;
    }

    if (!isDiscussionActive()) return;

    let consolidatedReport = `--- BÁO CÁO THẢO LUẬN NHÓM ĐẶC VỤ ---\n\n`;
    discussionHistory.slice(1).forEach(turn => {
        const cleanText = turn.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        consolidatedReport += `[${turn.agentName}]:\n${cleanText}\n\n`;
    });
    consolidatedReport += `------------------------------------\nHãy dựa trên báo cáo thảo luận của nhóm đặc vụ trên để đưa ra câu trả lời hoàn thiện cuối cùng cho người dùng.`;

    const userConsolidatedTurn = { role: "user", text: consolidatedReport };

    await runToolCallingLoop({
        sessionScope,
        api,
        sendChatMessageToUI,
        getPromptTurns: [userConsolidatedTurn],
        historyTurns: cleanHistoryTurns,
        maxLoops: 1,
        chatMode: "normal",
        uiType: "text",
        autoCommitHooks: false,
        isSessionActive: isDiscussionActive,
        requestContext: {
            abortSignal
        }
    });
}

module.exports = {
    executeUnstructuredSwarm
};