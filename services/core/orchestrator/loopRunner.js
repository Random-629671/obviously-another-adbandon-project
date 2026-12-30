const { nanoid } = require('nanoid');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const rateLimiter = require('../../../utils/core/rateLimiter.js');
const codingManager = require('../../coding/codingManager.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');
const { executeSingleTool } = require('./singleToolRunner.js');
const StreamBuffer = require('./streamBuffer.js');
const { createEnvelope, VALID_EMOTION_TONES } = require('../../../utils/core/contracts/envelopeContract.js');

/**
 * Tách biệt thẻ <think>...</think> ngay tại tầng Services trước khi ghi xuống Session.
 * @param {string} rawText
 * @returns {{ text: string, thoughts: string }}
 */
function extractInlineThoughts(rawText) {
    if (typeof rawText !== 'string' || !rawText.includes('<think>')) {
        return { text: rawText || '', thoughts: '' };
    }
    let thoughts = '';
    const text = rawText.replace(/<think>([\s\S]*?)<\/think>/gi, (_, p1) => {
        thoughts += p1.trim() + '\n';
        return '';
    }).trim();
    return { text, thoughts: thoughts.trim() };
}

/**
 * Xử lý vòng lặp gọi công cụ ở chế độ Normal Mode
 */
async function runNormalModeStep({
    api,
    promptTurns,
    historyTurns,
    sessionScope,
    sendChatMessageToUI,
    executedToolCalls,
    toolOutputsSummary,
    swarmMetadata,
    agentConfig,
    uiType,
    autoCommitHooks,
    isSessionActive,
    requestContext,
    constants,
    workingTurns = null
}) {
    let stepText = "";
    let stepThoughts = "";
    let fatalErrorEnvelope = null;

    const agentName = swarmMetadata?.agentName || agentConfig?.name;
    const agentKey = swarmMetadata?.agentKey;
    const flushTiming = constants.typing?.streamBufferFlushIntervalMs || 30;

    const streamBuffer = new StreamBuffer({
        flushIntervalMs: flushTiming,
        uiType,
        agentName,
        agentKey,
        onFlush: (envelopes) => sendChatMessageToUI(envelopes, {}, sessionScope)
    });

    const safeRequestContext = requestContext || {};

    const result = await rateLimiter.schedule(() => api.sendMessage(
        promptTurns,
        historyTurns,
        (chunk, isThought) => {
            if (!isSessionActive() || safeRequestContext.isAborted) {
                streamBuffer.clear();
                return;
            }

            // Phòng thủ kiểu dữ liệu: Nếu chunk là một Envelope đối tượng (ví dụ Socket Crash từ Provider)
            if (typeof chunk === 'object' && chunk !== null) {
                if (chunk.type === 'error' || chunk.meta?.isError) {
                    fatalErrorEnvelope = chunk;
                    streamBuffer.flush();
                    sendChatMessageToUI([chunk], {}, sessionScope);
                    return;
                }
            }

            if (typeof chunk === 'string') {
                if (isThought) {
                    const trimmedChunk = chunk.trim();
                    if (stepThoughts.length > 0 && trimmedChunk.length > 0) {
                        if (
                            chunk === stepThoughts ||
                            stepThoughts.trim() === trimmedChunk ||
                            (trimmedChunk.length > 15 && stepThoughts.includes(trimmedChunk)) ||
                            (trimmedChunk.length > 8 && stepThoughts.endsWith(chunk))
                        ) {
                            return;
                        }
                    }
                    stepThoughts += chunk;
                    streamBuffer.queueChunk(chunk, true);
                } else {
                    stepText += chunk;
                    streamBuffer.queueChunk(chunk, false);
                }
            }
        },
        safeRequestContext
    ));

    if (!isSessionActive() || safeRequestContext.isAborted || result?.finishReason === 'abort') {
        streamBuffer.destroy({ flush: false });
        return { isAborted: true };
    }

    // Nếu phát hiện lỗi sập socket hoặc sự cố nghiêm trọng từ Provider
    if (fatalErrorEnvelope || result?.finishReason === 'error') {
        if (!fatalErrorEnvelope) {
            streamBuffer.destroy({ flush: true });
            const fallbackErrorContent = result?.errorMessage || "Lỗi giao tiếp kết nối LLM Provider";
            const errorEnvelope = createEnvelope({
                id: `err_${Date.now()}`,
                type: 'error',
                content: fallbackErrorContent,
                tone: 'serious',
                meta: {
                    isChunk: true,
                    isDone: true,
                    isFinal: true,
                    isError: true,
                    sender: 'bot',
                    agentName,
                    agentKey,
                    errorCode: result?.errorCode || 'PROVIDER_ERROR'
                }
            });
            fatalErrorEnvelope = errorEnvelope;
            sendChatMessageToUI([errorEnvelope], {}, sessionScope);
        } else {
            streamBuffer.destroy({ flush: false });
        }

        if (stepThoughts.trim()) {
            await sessionScope.addTurn("model", stepThoughts.trim(), true, [], null, null, swarmMetadata);
        }
        if (stepText.trim()) {
            await sessionScope.addTurn("model", stepText.trim(), false, [], null, null, swarmMetadata);
        }

        const errorContent = fatalErrorEnvelope?.content || result?.errorMessage || "Lỗi giao tiếp kết nối LLM Provider";
        await sessionScope.addTurn("model", errorContent, false, [], null, null, {
            ...(swarmMetadata || {}),
            isError: true
        });
        return { shouldStop: true, stepText, stepThoughts, isError: true };
    }

    streamBuffer.destroy({ flush: true });

    if (stepText.includes('<think>')) {
        const extracted = extractInlineThoughts(stepText);
        stepText = extracted.text;
        if (extracted.thoughts) {
            stepThoughts = stepThoughts ? `${stepThoughts}\n${extracted.thoughts}` : extracted.thoughts;
        }
    }

    if (result && result.segments && !result.functionCalls && stepText.trim() === "" && stepThoughts.trim() === "") {
        const standardEnvelopes = result.segments.map(seg => {
            const isThought = Boolean(seg.tone === "thinking" || seg.isThought);
            const resolvedTone = isThought
                ? "thinking"
                : (VALID_EMOTION_TONES.includes(seg.tone) ? seg.tone : "serious");

            return createEnvelope({
                type: isThought ? "thought" : (uiType === "swarm_step" ? "swarm_step" : "text"),
                content: seg.message || "",
                tone: resolvedTone,
                meta: {
                    agentName,
                    agentKey,
                    isChunk: true,
                    isDone: true,
                    isError: Boolean(result.isError || seg.tone === "error")
                }
            });
        });
        sendChatMessageToUI(standardEnvelopes, {}, sessionScope);
        const errorText = result.segments.map(s => s.message).join("\n");
        const hasError = Boolean(result.isError || result.segments.some(s => s.tone === "error" || s.isError));
        await sessionScope.addTurn("model", errorText, false, [], null, null, { ...(swarmMetadata || {}), isError: hasError });
        return { shouldStop: true, stepText, stepThoughts };
    }

    if (result && result.functionCalls && result.functionCalls.length > 0) {
        sendChatMessageToUI([
            createEnvelope({
                type: uiType === "swarm_step" ? "swarm_step" : "text",
                content: "",
                tone: "neutral",
                meta: {
                    agentName,
                    agentKey,
                    isDone: true
                }
            })
        ], {}, sessionScope);

        if (stepThoughts.trim()) {
            await sessionScope.addTurn("model", stepThoughts.trim(), true, [], null, null, swarmMetadata);
        }

        const toolCalls = result.functionCalls;
        toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

        if (Array.isArray(workingTurns)) {
            workingTurns.push({
                role: "model",
                text: stepText.trim(),
                isThought: false,
                attachments: [],
                toolCalls: [...toolCalls],
                toolResult: null,
                metadata: swarmMetadata || {}
            });
        }

        await sessionScope.addTurn("model", stepText.trim(), false, [], toolCalls, null, swarmMetadata);

        const continueLoopObj = { value: true };
        for (const call of toolCalls) {
            if (!isSessionActive() || safeRequestContext.isAborted) {
                return { isAborted: true, stepText, stepThoughts };
            }

            await executeSingleTool({
                call,
                executedToolCalls,
                sessionScope,
                sendChatMessageToUI,
                continueLoopObj,
                isNeuro: false,
                swarmMetadata,
                workingTurns
            });

            toolOutputsSummary.push(`Tool '${call.name}' called with args ${JSON.stringify(call.args)}`);

            if (autoCommitHooks && (call.name === 'write_workspace_file' || call.name === 'patch_workspace_file')) {
                const relPath = call.args?.relative_path || 'unknown';
                await codingManager.postAgentWriteHook(call.name, relPath);
            }

            if (!continueLoopObj.value) {
                if (sessionScope && typeof sessionScope.flushImmediately === 'function') {
                    await sessionScope.flushImmediately();
                }
                return { shouldStop: true, stepText, stepThoughts };
            }
        }

        if (sessionScope && typeof sessionScope.flushImmediately === 'function') {
            await sessionScope.flushImmediately();
        }

        return { hasToolCalls: true, stepText, stepThoughts };
    }

    if (stepThoughts.trim()) {
        await sessionScope.addTurn("model", stepThoughts.trim(), true, [], null, null, swarmMetadata);
    }
    if (stepText.trim()) {
        await sessionScope.addTurn("model", stepText.trim(), false, [], null, null, swarmMetadata);
    }

    return { shouldStop: true, stepText, stepThoughts };
}

/**
 * Xử lý vòng lặp gọi công cụ ở chế độ Neuro Mode
 */
async function runNeuroModeStep({
    api,
    promptTurns,
    historyTurns,
    sessionScope,
    sendChatMessageToUI,
    executedToolCalls,
    swarmMetadata,
    autoCommitHooks,
    isSessionActive,
    requestContext,
    workingTurns = null
}) {
    const safeRequestContext = requestContext || {};
    const result = await rateLimiter.schedule(() => api.sendMessage(
        promptTurns,
        historyTurns,
        null,
        safeRequestContext
    ));

    if (!isSessionActive() || safeRequestContext.isAborted || result?.finishReason === 'abort') {
        return { isAborted: true };
    }

    if (result?.finishReason === 'error') {
        const errorContent = result?.errorMessage || "Lỗi giao tiếp kết nối LLM Provider";
        const errorEnvelope = createEnvelope({
            id: `err_${Date.now()}`,
            type: 'error',
            content: errorContent,
            tone: 'serious',
            meta: {
                isChunk: true,
                isDone: true,
                isFinal: true,
                isError: true,
                sender: 'bot',
                errorCode: result?.errorCode || 'PROVIDER_ERROR'
            }
        });
        sendChatMessageToUI([errorEnvelope], {}, sessionScope);
        await sessionScope.addTurn("model", errorContent, false, [], null, null, {
            ...(swarmMetadata || {}),
            isError: true
        });
        return { shouldStop: true, isError: true };
    }

    if (result && result.functionCalls && result.functionCalls.length > 0) {
        const precedingEnvelopes = [];
        if (result.precedingThoughts && result.precedingThoughts.trim()) {
            precedingEnvelopes.push(createEnvelope({
                type: 'thought',
                content: result.precedingThoughts.trim(),
                tone: 'thinking',
                meta: { isDone: true }
            }));
        }
        if (result.precedingText && result.precedingText.trim() && result.precedingText !== '...') {
            precedingEnvelopes.push(createEnvelope({
                type: 'text',
                content: result.precedingText.trim(),
                tone: 'neutral',
                meta: { isDone: true }
            }));
        }
        if (precedingEnvelopes.length > 0) {
            sendChatMessageToUI(precedingEnvelopes, {}, sessionScope);
        }

        if (result.precedingThoughts && result.precedingThoughts.trim()) {
            await sessionScope.addTurn("model", result.precedingThoughts.trim(), true, [], null, null, swarmMetadata);
        }

        const toolCalls = result.functionCalls;
        toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

        if (Array.isArray(workingTurns)) {
            workingTurns.push({
                role: "model",
                text: result.precedingText?.trim() || "",
                isThought: false,
                attachments: [],
                toolCalls: [...toolCalls],
                toolResult: null,
                metadata: swarmMetadata || {}
            });
        }

        await sessionScope.addTurn("model", result.precedingText?.trim() || "", false, [], toolCalls, null, swarmMetadata);

        const continueLoopObj = { value: true };
        for (const call of toolCalls) {
            if (!isSessionActive() || safeRequestContext.isAborted) {
                return { isAborted: true };
            }

            await executeSingleTool({
                call,
                executedToolCalls,
                sessionScope,
                sendChatMessageToUI,
                continueLoopObj,
                isNeuro: true,
                swarmMetadata,
                workingTurns
            });

            if (autoCommitHooks && (call.name === 'write_workspace_file' || call.name === 'patch_workspace_file')) {
                const relPath = call.args?.relative_path || 'unknown';
                await codingManager.postAgentWriteHook(call.name, relPath);
            }

            if (!continueLoopObj.value) {
                if (sessionScope && typeof sessionScope.flushImmediately === 'function') {
                    await sessionScope.flushImmediately();
                }
                return { shouldStop: true };
            }
        }

        if (sessionScope && typeof sessionScope.flushImmediately === 'function') {
            await sessionScope.flushImmediately();
        }

        return { hasToolCalls: true };
    }

    if (result && result.segments) {
        let actualThoughts = "";
        let responseText = "";
        const filteredSegments = result.segments.filter(seg => seg.message !== "...");

        const hasError = Boolean(result.isError || filteredSegments.some(seg => seg.tone === "error" || seg.isError));

        const standardEnvelopes = filteredSegments.map(seg => {
            const isThought = Boolean(seg.tone === "thinking" || seg.isThought);
            const isErrSeg = Boolean(seg.tone === "error" || seg.isError);
            const resolvedTone = isThought
                ? "thinking"
                : (isErrSeg ? "serious" : (VALID_EMOTION_TONES.includes(seg.tone) ? seg.tone : "neutral"));

            return createEnvelope({
                type: isErrSeg ? "error" : (isThought ? "thought" : "text"),
                content: seg.message || "",
                tone: resolvedTone,
                meta: {
                    isError: isErrSeg,
                    isThought,
                    delay: seg.delay
                }
            });
        });

        filteredSegments.forEach(seg => {
            if (seg.tone === "thinking" || seg.isThought) {
                actualThoughts += (seg.message || "") + "\n";
            } else {
                responseText += (seg.message || "") + "\n";
            }
        });

        if (actualThoughts.trim()) {
            await sessionScope.addTurn("model", actualThoughts.trim(), true, [], null, null, swarmMetadata);
        }
        if (responseText.trim()) {
            await sessionScope.addTurn("model", responseText.trim(), false, [], null, null, { ...(swarmMetadata || {}), isError: hasError });
        }

        const totalTokens = result.usage?.total_tokens;
        sendChatMessageToUI(standardEnvelopes, { totalTokens }, sessionScope);

        return {
            shouldStop: true,
            lastSegments: standardEnvelopes,
            lastUsageTokens: totalTokens
        };
    }

    return { shouldStop: true };
}

/**
 * Vòng lặp điều phối gọi LLM và thực thi công cụ MCP thống nhất
 */
async function runToolCallingLoop({
    sessionScope,
    api,
    sendChatMessageToUI,
    getPromptTurns,
    historyTurns = [],
    maxLoops = 5,
    chatMode = "normal",
    swarmMetadata = null,
    uiType = "text",
    agentConfig = null,
    autoCommitHooks = false,
    isSessionActive = () => true,
    requestContext = {}
}) {
    const constants = projectConstantsHandler.getConstantsSync();
    const executedToolCalls = [];
    const toolOutputsSummary = [];
    const safeRequestContext = { ...(requestContext || {}), chatMode };

    let continueLoop = true;
    let loopCount = 0;
    let fullAccumulatedText = "";
    let fullAccumulatedThoughts = "";
    let lastStepText = "";
    let finalResponseText = "";
    let lastSegments = null;
    let lastUsageTokens = null;
    let hasFatalError = false;

    const initialPrompt = typeof getPromptTurns === 'function' ? getPromptTurns(0) : getPromptTurns;
    let workingTurns = Array.isArray(initialPrompt) ? [...initialPrompt] : (initialPrompt ? [initialPrompt] : []);

    if (workingTurns.length === 0 && sessionScope && typeof sessionScope.getTurns === 'function') {
        const sessionTurns = sessionScope.getTurns();
        if (sessionTurns.length > 0) {
            const lastTurn = sessionTurns[sessionTurns.length - 1];
            if (lastTurn.role === 'user' || lastTurn.role === 'system') {
                workingTurns = [lastTurn];
            }
        }
    }

    while (continueLoop && loopCount < maxLoops) {
        if (!isSessionActive() || safeRequestContext.isAborted) return { isAborted: true };

        let promptTurns = workingTurns;
        if (typeof getPromptTurns === 'function' && loopCount > 0) {
            const dynamicPrompt = getPromptTurns(loopCount);
            if (Array.isArray(dynamicPrompt) && dynamicPrompt.length > 0) {
                const firstRole = dynamicPrompt[0]?.role;
                if (firstRole === 'user' || (firstRole === 'system' && !dynamicPrompt[0]?.toolResult)) {
                    promptTurns = dynamicPrompt;
                    workingTurns = [...dynamicPrompt];
                } else if (workingTurns && workingTurns.length > 0) {
                    promptTurns = workingTurns;
                }
            }
        }

        if (chatMode === "normal") {
            const stepResult = await runNormalModeStep({
                api,
                promptTurns,
                historyTurns,
                sessionScope,
                sendChatMessageToUI,
                executedToolCalls,
                toolOutputsSummary,
                swarmMetadata,
                agentConfig,
                uiType,
                autoCommitHooks,
                isSessionActive,
                requestContext: safeRequestContext,
                constants,
                workingTurns
            });

            if (stepResult?.isAborted) return { isAborted: true };

            if (stepResult?.stepText) {
                fullAccumulatedText += stepResult.stepText;
                lastStepText = stepResult.stepText;
            }
            if (stepResult?.stepThoughts) {
                fullAccumulatedThoughts += stepResult.stepThoughts;
            }
            if (stepResult?.isError) {
                hasFatalError = true;
            }

            if (stepResult?.shouldStop) {
                finalResponseText = stepResult.stepText || lastStepText;
                continueLoop = false;
                break;
            }

            if (stepResult?.hasToolCalls) {
                loopCount++;
                continue;
            }

            continueLoop = false;
        } else {
            const stepResult = await runNeuroModeStep({
                api,
                promptTurns,
                historyTurns,
                sessionScope,
                sendChatMessageToUI,
                executedToolCalls,
                swarmMetadata,
                autoCommitHooks,
                isSessionActive,
                requestContext: safeRequestContext,
                workingTurns
            });

            if (stepResult?.isAborted) return { isAborted: true };

            if (stepResult?.lastSegments) lastSegments = stepResult.lastSegments;
            if (stepResult?.lastUsageTokens) lastUsageTokens = stepResult.lastUsageTokens;
            if (stepResult?.isError) hasFatalError = true;

            if (stepResult?.shouldStop) {
                continueLoop = false;
                break;
            }

            if (stepResult?.hasToolCalls) {
                loopCount++;
                continue;
            }

            continueLoop = false;
        }
    }

    if (!isSessionActive() || safeRequestContext.isAborted) {
        return { isAborted: true };
    }

    const totalTokens = lastUsageTokens || estimateSessionTokens(sessionScope.getTurns());

    if (uiType === "swarm_step") {
        sendChatMessageToUI([
            createEnvelope({
                type: 'swarm_step',
                content: '',
                tone: 'neutral',
                meta: {
                    agentName: swarmMetadata?.agentName || agentConfig?.name,
                    agentKey: swarmMetadata?.agentKey,
                    isDone: true,
                    isStepDone: true
                }
            })
        ], {}, sessionScope);
    } else if (!hasFatalError) {
        sendChatMessageToUI([
            createEnvelope({
                type: 'text',
                content: '',
                tone: 'neutral',
                meta: {
                    isDone: true,
                    isFinal: true,
                    totalTokens
                }
            })
        ], { totalTokens }, sessionScope);
    }

    return {
        accumulatedText: fullAccumulatedText,
        accumulatedThoughts: fullAccumulatedThoughts,
        lastStepText,
        finalResponseText: finalResponseText || lastStepText || fullAccumulatedText,
        toolOutputsSummary,
        segments: lastSegments,
        totalTokens
    };
}

module.exports = {
    runToolCallingLoop
};
