const { nanoid } = require('nanoid');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const rateLimiter = require('../../../utils/core/rateLimiter.js');
const codingManager = require('../../coding/codingManager.js');
const { estimateSessionTokens } = require('./tokenEstimator.js');
const { executeSingleTool } = require('./singleToolRunner.js');
const StreamBuffer = require('./streamBuffer.js');
const {
    createTextSegment,
    createThoughtSegment,
    createSwarmStepSegment
} = require('./segmentFactory.js');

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
    constants
}) {
    let stepText = "";
    let stepThoughts = "";

    const agentName = swarmMetadata?.agentName || agentConfig?.name;
    const agentKey = swarmMetadata?.agentKey;
    const flushTiming = constants.typing?.streamBufferFlushIntervalMs || 30;

    const streamBuffer = new StreamBuffer({
        flushIntervalMs: flushTiming,
        uiType,
        agentName,
        agentKey,
        onFlush: (segments) => sendChatMessageToUI(segments, {}, sessionScope)
    });

    const safeRequestContext = requestContext || {};

    const result = await rateLimiter.schedule(() => api.sendMessage(
        promptTurns,
        historyTurns,
        (chunk, isThought) => {
            if (!isSessionActive()) return;
            if (isThought) {
                stepThoughts += chunk;
                streamBuffer.queueChunk(chunk, true);
            } else {
                stepText += chunk;
                streamBuffer.queueChunk(chunk, false);
            }
        },
        safeRequestContext
    ));

    streamBuffer.destroy();

    if (!isSessionActive()) return { isAborted: true };

    // Xử lý trường hợp mô hình trả về segments lỗi hoặc văn bản rỗng
    if (result && result.segments && !result.functionCalls && stepText.trim() === "" && stepThoughts.trim() === "") {
        const standardSegments = result.segments.map(seg => ({
            type: (seg.tone === "thinking" || seg.isThought) ? "thought" : (uiType === "swarm_step" ? "swarm_step" : "text"),
            tone: seg.tone || "neutral",
            agentName,
            agentKey,
            content: seg.message,
            message: seg.message,
            isChunk: true,
            isDone: true,
            meta: { agentName, agentKey, isError: !!(result.isError || seg.tone === "error") }
        }));
        sendChatMessageToUI(standardSegments, {}, sessionScope);
        const errorText = result.segments.map(s => s.message).join("\n");
        const hasError = !!(result.isError || result.segments.some(s => s.tone === "error" || s.isError));
        await sessionScope.addTurn("model", errorText, false, [], null, null, { ...(swarmMetadata || {}), isError: hasError });
        return { shouldStop: true, stepText, stepThoughts };
    }

    // Xử lý khi mô hình yêu cầu gọi Tool
    if (result && result.functionCalls && result.functionCalls.length > 0) {
        sendChatMessageToUI([
            uiType === "swarm_step"
                ? createSwarmStepSegment({ agentName, agentKey, isDone: true })
                : createTextSegment({ agentName, agentKey, isDone: true })
        ], {}, sessionScope);

        if (stepThoughts.trim()) {
            await sessionScope.addTurn("model", stepThoughts.trim(), true, [], null, null, swarmMetadata);
        }

        const toolCalls = result.functionCalls;
        toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

        await sessionScope.addTurn("model", stepText.trim(), false, [], toolCalls, null, swarmMetadata);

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

            if (autoCommitHooks && (call.name === 'write_workspace_file' || call.name === 'patch_workspace_file')) {
                const relPath = call.args?.relative_path || 'unknown';
                await codingManager.postAgentWriteHook(call.name, relPath);
            }

            if (!continueLoopObj.value) {
                return { shouldStop: true, stepText, stepThoughts };
            }
        }

        return { hasToolCalls: true, stepText, stepThoughts };
    }

    // Trường hợp kết thúc lượt phản hồi thông thường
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
    requestContext
}) {
    const safeRequestContext = requestContext || {};
    const result = await rateLimiter.schedule(() => api.sendMessage(
        promptTurns,
        historyTurns,
        null,
        safeRequestContext
    ));

    if (!isSessionActive()) return { isAborted: true };

    if (result && result.functionCalls && result.functionCalls.length > 0) {
        const precedingSegments = [];
        if (result.precedingThoughts && result.precedingThoughts.trim()) {
            precedingSegments.push(createThoughtSegment({ content: result.precedingThoughts.trim(), isDone: true }));
        }
        if (result.precedingText && result.precedingText.trim() && result.precedingText !== '...') {
            precedingSegments.push(createTextSegment({ content: result.precedingText.trim(), isDone: true }));
        }
        if (precedingSegments.length > 0) {
            sendChatMessageToUI(precedingSegments, {}, sessionScope);
        }

        if (result.precedingThoughts && result.precedingThoughts.trim()) {
            await sessionScope.addTurn("model", result.precedingThoughts.trim(), true, [], null, null, swarmMetadata);
        }

        const toolCalls = result.functionCalls;
        toolCalls.forEach(tc => { if (!tc.id) tc.id = `call_${nanoid(8)}`; });

        await sessionScope.addTurn("model", result.precedingText?.trim() || "", false, [], toolCalls, null, swarmMetadata);

        const continueLoopObj = { value: true };
        for (const call of toolCalls) {
            await executeSingleTool({
                call,
                executedToolCalls,
                sessionScope,
                sendChatMessageToUI,
                continueLoopObj,
                isNeuro: true,
                swarmMetadata
            });

            if (autoCommitHooks && (call.name === 'write_workspace_file' || call.name === 'patch_workspace_file')) {
                const relPath = call.args?.relative_path || 'unknown';
                await codingManager.postAgentWriteHook(call.name, relPath);
            }

            if (!continueLoopObj.value) {
                return { shouldStop: true };
            }
        }
        return { hasToolCalls: true };
    }

    if (result && result.segments) {
        let actualThoughts = "";
        let responseText = "";
        const filteredSegments = result.segments.filter(seg => seg.message !== "...");

        const hasError = !!(result.isError || filteredSegments.some(seg => seg.tone === "error" || seg.isError));

        const standardSegments = filteredSegments.map(seg => ({
            type: (seg.tone === "thinking" || seg.isThought) ? "thought" : "text",
            content: seg.message,
            message: seg.message,
            tone: seg.tone,
            delay: seg.delay,
            meta: { isError: !!(seg.tone === "error" || seg.isError) }
        }));

        filteredSegments.forEach(seg => {
            if (seg.tone === "thinking" || seg.isThought) {
                actualThoughts += seg.message + "\n";
            } else {
                responseText += seg.message + "\n";
            }
        });

        if (actualThoughts.trim()) await sessionScope.addTurn("model", actualThoughts.trim(), true, [], null, null, swarmMetadata);
        if (responseText.trim()) await sessionScope.addTurn("model", responseText.trim(), false, [], null, null, { ...(swarmMetadata || {}), isError: hasError });

        const totalTokens = result.usage?.total_tokens;
        sendChatMessageToUI(standardSegments, { totalTokens }, sessionScope);

        return {
            shouldStop: true,
            lastSegments: standardSegments,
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
    let lastSegments = null;
    let lastUsageTokens = null;

    while (continueLoop && loopCount < maxLoops) {
        if (!isSessionActive()) return { isAborted: true };

        const promptTurns = typeof getPromptTurns === 'function' ? getPromptTurns(loopCount) : getPromptTurns;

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
                constants
            });

            if (stepResult?.isAborted) return { isAborted: true };

            if (stepResult?.stepText) fullAccumulatedText += stepResult.stepText;
            if (stepResult?.stepThoughts) fullAccumulatedThoughts += stepResult.stepThoughts;

            if (stepResult?.shouldStop) {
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
                requestContext: safeRequestContext
            });

            if (stepResult?.isAborted) return { isAborted: true };

            if (stepResult?.lastSegments) lastSegments = stepResult.lastSegments;
            if (stepResult?.lastUsageTokens) lastUsageTokens = stepResult.lastUsageTokens;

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

    const totalTokens = lastUsageTokens || estimateSessionTokens(sessionScope.getTurns());

    if (uiType === "swarm_step") {
        sendChatMessageToUI([
            createSwarmStepSegment({
                agentName: swarmMetadata?.agentName || agentConfig?.name,
                agentKey: swarmMetadata?.agentKey,
                isDone: true,
                isStepDone: true
            })
        ], {}, sessionScope);
    } else {
        sendChatMessageToUI([
            createTextSegment({
                isDone: true,
                isFinal: true,
                meta: { totalTokens }
            })
        ], { totalTokens }, sessionScope);
    }

    return {
        accumulatedText: fullAccumulatedText,
        accumulatedThoughts: fullAccumulatedThoughts,
        toolOutputsSummary,
        segments: lastSegments,
        totalTokens
    };
}

module.exports = {
    runToolCallingLoop
};