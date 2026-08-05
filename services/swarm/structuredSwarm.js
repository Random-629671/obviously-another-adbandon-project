const { nanoid } = require('nanoid');
const log = require('../../utils/core/logger.js');
const agentManager = require('./agentManager.js');
const rateLimiter = require('../../utils/core/rateLimiter.js');
const { executeSingleTool } = require('../core/orchestrator/toolExecutor.js');

async function executeStructuredSwarm({
    flowConfig,
    swarmQueryCleaned,
    sessionScope,
    api,
    sendChatMessageToUI,
    isSessionActive,
    initialTurnsCount,
    historyTurns,
    originalSystemPrompt
}) {
    const stateManager = require('../session/stateManager.js');
    const state = stateManager.getState();
    const steps = flowConfig.steps || [];
    let subAgentResponses = [];

    try {
        for (let i = 0; i < steps.length; i++) {
            if (!isSessionActive()) return;

            const step = steps[i];
            const agentConfig = await agentManager.getAgent(step.agent);
            const agentPrompt = await agentManager.getAgentSystemPrompt(step.agent);

            let promptText = `Bạn là đặc vụ: ${agentConfig.name} (${agentConfig.role}).\nNhiệm vụ của bạn: ${agentConfig.systemPrompt}\n\nYêu cầu ban đầu của người dùng: "${swarmQueryCleaned}"\n\n`;
            if (subAgentResponses.length > 0) {
                promptText += `Kết quả phân tích từ các đặc vụ trước:\n`;
                subAgentResponses.forEach(res => {
                    promptText += `- [Đặc vụ ${res.name}]:\n"""\n${res.text}\n"""\n\n`;
                });
            }
            promptText += `Hãy đưa ra phản hồi chuyên môn chi tiết của bạn để phục vụ bước tiếp theo.`;

            state.config.overrideSystemInstruction = agentPrompt;
            state.config.activeAgentKey = step.agent;

            const agentBoxKey = `${step.agent}_${i}`;
            const swarmMetadata = {
                isSwarmInternal: true,
                agentName: agentConfig.name,
                agentKey: agentBoxKey
            };

            const executedToolCalls = [];
            let continueAgentLoop = true;
            let agentLoopCount = 0;
            const maxAgentLoops = 5;

            let fullStepText = "";
            let fullStepThoughts = "";
            let toolOutputsSummary = [];

            while (continueAgentLoop && agentLoopCount < maxAgentLoops) {
                if (!isSessionActive()) return;

                const currentTurns = sessionScope.getTurns();
                const turnsSinceSwarm = currentTurns.slice(initialTurnsCount);

                let promptTurns = [];
                if (turnsSinceSwarm.length === 0) {
                    promptTurns = [{ role: "user", text: promptText }];
                } else {
                    promptTurns = [{ role: "user", text: promptText }];
                    turnsSinceSwarm.forEach(t => {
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
                }

                let stepText = "";
                let stepThoughts = "";

                const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                    if (!isSessionActive()) return;
                    if (isThought) {
                        stepThoughts += chunk;
                        fullStepThoughts += chunk;
                    } else {
                        stepText += chunk;
                        fullStepText += chunk;
                    }
                    sendChatMessageToUI([{
                        tone: "swarm-step",
                        agentName: agentConfig.name,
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
                        toolOutputsSummary.push(`Tool '${call.name}' called with args ${JSON.stringify(call.args)}`);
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
                agentName: agentConfig.name,
                agentKey: agentBoxKey,
                message: "",
                isChunk: true,
                isDone: true,
                isStepDone: true
            }], {}, sessionScope);

            let cleanAgentText = fullStepText.replace(/\[Calling tool\.\.\.\]/g, "").trim();
            if (!cleanAgentText && toolOutputsSummary.length > 0) {
                cleanAgentText = `Đã thực thi các công cụ:\n- ` + toolOutputsSummary.join("\n- ");
            } else if (toolOutputsSummary.length > 0) {
                cleanAgentText += `\n\n(Thao tác công cụ thực hiện: ${toolOutputsSummary.join("; ")})`;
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

        let finalPrompt = `Bạn là đặc vụ quản lý chính: ${mainAgentConfig.name}.\nNhiệm vụ của bạn: ${mainAgentConfig.systemPrompt}\n\nYêu cầu ban đầu của người dùng: "${swarmQueryCleaned}"\n\n`;
        subAgentResponses.forEach(res => {
            finalPrompt += `Bản báo cáo từ đặc vụ ${res.name}:\n"""\n${res.text}\n"""\n\n`;
        });
        finalPrompt += `Hãy tổng hợp tất cả thông tin, sửa chữa các lỗi logic đã chỉ ra, hoàn thiện giải pháp sạch đẹp và thực thi các chỉnh sửa cần thiết (qua công cụ nếu có) để đưa ra phản hồi xuất sắc nhất cho người dùng.`;

        state.config.overrideSystemInstruction = mainAgentPrompt;
        state.config.activeAgentKey = mainAgentKey;

        let continueMainLoop = true;
        let mainLoopCount = 0;
        const maxMainLoops = 5;
        const executedMainToolCalls = [];
        const mainInitialTurnsCount = sessionScope.getTurns().length;

        while (continueMainLoop && mainLoopCount < maxMainLoops) {
            if (!isSessionActive()) return;

            const currentTurns = sessionScope.getTurns();
            const turnsSinceMain = currentTurns.slice(mainInitialTurnsCount);

            let promptTurns = [];
            if (turnsSinceMain.length === 0) {
                promptTurns = [{ role: "user", text: finalPrompt }];
            } else {
                promptTurns = [{ role: "user", text: finalPrompt }];
                turnsSinceMain.forEach(t => {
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
            }

            let stepText = "";
            let stepThoughts = "";

            const result = await rateLimiter.schedule(() => api.sendMessage(promptTurns, historyTurns, (chunk, isThought) => {
                if (!isSessionActive()) return;
                if (isThought) {
                    stepThoughts += chunk;
                    sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }], {}, sessionScope);
                } else {
                    stepText += chunk;
                    sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }], {}, sessionScope);
                }
            }));

            if (!isSessionActive()) return;

            if (result && result.functionCalls && result.functionCalls.length > 0) {
                const toolCalls = result.functionCalls;
                toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

                if (stepThoughts.trim()) {
                    await sessionScope.addTurn("model", stepThoughts.trim(), true);
                }
                await sessionScope.addTurn("model", stepText.trim(), false, [], toolCalls);

                const continueLoopObj = { value: true };
                for (const call of toolCalls) {
                    await executeSingleTool({
                        call,
                        executedToolCalls: executedMainToolCalls,
                        sessionScope,
                        sendChatMessageToUI,
                        continueLoopObj,
                        isNeuro: false
                    });
                    if (!continueLoopObj.value) {
                        continueMainLoop = false;
                        break;
                    }
                }
                if (!continueLoopObj.value) break;

                mainLoopCount++;
                continue;
            }

            if (stepThoughts.trim()) {
                await sessionScope.addTurn("model", stepThoughts.trim(), true);
            }
            if (stepText.trim()) {
                await sessionScope.addTurn("model", stepText.trim(), false);
            }

            continueMainLoop = false;
        }

        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
    } finally {
        state.config.overrideSystemInstruction = originalSystemPrompt;
        state.config.activeAgentKey = null;
    }
}

module.exports = {
    executeStructuredSwarm
};