const { nanoid } = require('nanoid');
const log = require('../../utils/core/logger.js');
const agentManager = require('./agentManager.js');
const rateLimiter = require('../../utils/core/rateLimiter.js');
const { executeSingleTool } = require('../core/orchestrator/toolExecutor.js');

async function executeUnstructuredSwarm({
    flowConfig,
    swarmQueryCleaned,
    sessionScope,
    api,
    sendChatMessageToUI,
    isSessionActive,
    historyTurns,
    originalSystemPrompt
}) {
    const stateManager = require('../session/stateManager.js');
    const state = stateManager.getState();
    const agents = flowConfig.agents || [];
    let discussionHistory = [
        { role: "user", text: swarmQueryCleaned, agentName: "User", agentKey: "user" }
    ];

    let round = 0;
    const maxRounds = 4;
    let consensusReached = false;
    const consensusKeyword = flowConfig.consensus_keyword || "CONSENSUS_REACHED";

    try {
        while (!consensusReached && round < maxRounds) {
            log.info(`[SwarmOrchestrator] Bắt đầu thảo luận tự do vòng ${round + 1}`);
            for (const agentKey of agents) {
                if (consensusReached || !isSessionActive()) break;

                const agentConfig = await agentManager.getAgent(agentKey);
                const agentPrompt = await agentManager.getAgentSystemPrompt(agentKey);

                state.config.overrideSystemInstruction = agentPrompt + 
                    `\n\nBạn đang thảo luận tự do với các đặc vụ khác. Khi cả nhóm đã thống nhất và đạt được giải pháp kỹ thuật cuối cùng tối ưu, hãy viết chữ '${consensusKeyword}' ở cuối tin nhắn của bạn để báo hiệu kết thúc cuộc thảo luận.`;
                state.config.activeAgentKey = agentKey;

                const agentBoxKey = `${agentKey}_round_${round}`;
                const swarmMetadata = {
                    isSwarmInternal: true,
                    agentName: `${agentConfig.name} (Vòng ${round + 1})`,
                    agentKey: agentBoxKey
                };

                const executedToolCalls = [];
                let continueAgentLoop = true;
                let agentLoopCount = 0;
                const maxAgentLoops = 5;

                let fullAgentText = "";
                let fullAgentThoughts = "";

                const agentStepInitialTurnsCount = sessionScope.getTurns().length;

                while (continueAgentLoop && agentLoopCount < maxAgentLoops) {
                    if (!isSessionActive()) return;

                    let promptTurns = [];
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
                    stepTurns.forEach(t => {
                        if (t.role === 'model') {
                            promptTurns.push({ 
                                role: 'model', 
                                text: t.text || "", 
                                toolCalls: t.toolCalls || null,
                                functionCalls: t.toolCalls || null 
                            });
                        } else if (t.role === 'system') {
                            promptTurns.push({ 
                                role: 'system', 
                                text: t.text || "", 
                                toolResult: t.toolResult || null 
                            });
                        } else if (t.role === 'user') {
                            promptTurns.push({ role: 'user', text: t.text || "" });
                        }
                    });

                    let stepText = "";
                    let stepThoughts = "";

                    const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, [], (chunk, isThought) => {
                        if (!isSessionActive()) return;
                        if (isThought) {
                            stepThoughts += chunk;
                            fullAgentThoughts += chunk;
                        } else {
                            stepText += chunk;
                            fullAgentText += chunk;
                        }
                        sendChatMessageToUI([{
                            tone: "swarm-step",
                            agentName: `${agentConfig.name} (Vòng ${round + 1})`,
                            agentKey: agentBoxKey,
                            message: chunk,
                            isThought: !!isThought,
                            isChunk: true,
                            isDone: false
                        }], {}, sessionScope);
                    }));

                    if (!isSessionActive()) return;

                    if (result && result.functionCalls && result.functionCalls.length > 0) {
                        const toolCalls = result.functionCalls;
                        toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

                        if (stepThoughts.trim()) {
                            await sessionScope.addTurn("model", stepThoughts.trim(), true, [], null, null, swarmMetadata);
                        }
                        if (stepText.trim()) {
                            await sessionScope.addTurn("model", stepText.trim(), false, [], toolCalls, null, swarmMetadata);
                        } else {
                            await sessionScope.addTurn("model", "", false, [], toolCalls, null, swarmMetadata);
                        }

                        const continueLoopObj = { value: true };
                        for (const call of toolCalls) {
                            await executeSingleTool({
                                call,
                                executedToolCalls,
                                sessionScope,
                                sendChatMessageToUI,
                                continueLoopObj,
                                isNeuro: false,
                                swarmMetadata
                            });
                            if (!continueLoopObj.value) {
                                continueAgentLoop = false;
                                break;
                            }
                        }
                        if (!continueLoopObj.value) break;

                        agentLoopCount++;
                        continue;
                    }

                    if (stepThoughts.trim()) {
                        await sessionScope.addTurn("model", stepThoughts.trim(), true, [], null, null, swarmMetadata);
                    }
                    if (stepText.trim()) {
                        await sessionScope.addTurn("model", stepText.trim(), false, [], null, null, swarmMetadata);
                    }

                    continueAgentLoop = false;
                }

                sendChatMessageToUI([{
                    tone: "swarm-step",
                    agentName: `${agentConfig.name} (Vòng ${round + 1})`,
                    agentKey: agentBoxKey,
                    message: "",
                    isChunk: true,
                    isDone: true,
                    isStepDone: true
                }], {}, sessionScope);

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

        if (!isSessionActive()) return;

        let consolidatedReport = `--- BÁO CÁO THẢO LUẬN NHÓM ĐẶC VỤ ---\n\n`;
        discussionHistory.slice(1).forEach(turn => {
            const cleanText = turn.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
            consolidatedReport += `[${turn.agentName}]:\n${cleanText}\n\n`;
        });
        consolidatedReport += `------------------------------------\nHãy dựa trên báo cáo thảo luận của nhóm đặc vụ trên để đưa ra câu trả lời hoàn thiện cuối cùng cho người dùng.`;

        state.config.overrideSystemInstruction = originalSystemPrompt;
        state.config.activeAgentKey = null;

        let finalResponseThoughts = "";
        let finalResponseText = "";
        const userConsolidatedTurn = { role: "user", text: consolidatedReport };

        await rateLimiter.schedule(() => api.sendMessage([userConsolidatedTurn], historyTurns, (chunk, isThought) => {
            if (!isSessionActive()) return;
            if (isThought) {
                finalResponseThoughts += chunk;
                sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }], {}, sessionScope);
            } else {
                finalResponseText += chunk;
                sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }], {}, sessionScope);
            }
        }));

        if (!isSessionActive()) return;
        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);

        if (finalResponseThoughts.trim()) {
            await sessionScope.addTurn("model", finalResponseThoughts.trim(), true);
        }
        if (finalResponseText.trim()) {
            await sessionScope.addTurn("model", finalResponseText.trim(), false);
        }
    } finally {
        state.config.overrideSystemInstruction = originalSystemPrompt;
        state.config.activeAgentKey = null;
    }
}

module.exports = {
    executeUnstructuredSwarm
};