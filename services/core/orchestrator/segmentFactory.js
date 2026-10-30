/**
 * Factory chuẩn hóa các envelope payload gửi đến Renderer UI
 */

function createThoughtSegment({
    content = "",
    tone = "thinking",
    agentName = null,
    agentKey = null,
    isChunk = true,
    isDone = false
}) {
    return {
        type: "thought",
        tone,
        agentName,
        agentKey,
        content,
        message: content,
        isThought: true,
        isChunk,
        isDone,
        meta: { agentName, agentKey }
    };
}

function createTextSegment({
    content = "",
    tone = "neutral",
    agentName = null,
    agentKey = null,
    isChunk = true,
    isDone = false,
    isFinal = false,
    meta = {}
}) {
    return {
        type: "text",
        tone,
        agentName,
        agentKey,
        content,
        message: content,
        isThought: false,
        isChunk,
        isDone,
        isFinal,
        meta: { agentName, agentKey, ...meta }
    };
}

function createSwarmStepSegment({
    content = "",
    tone = "swarm-step",
    agentName = null,
    agentKey = null,
    isThought = false,
    isChunk = true,
    isDone = false,
    isStepDone = false
}) {
    return {
        type: "swarm_step",
        tone,
        agentName,
        agentKey,
        content,
        message: content,
        isThought: !!isThought,
        isChunk,
        isDone,
        isStepDone,
        meta: { agentName, agentKey }
    };
}

function createToolCallSegment({
    callId,
    toolName,
    args = {},
    agentKey = null,
    agentName = null
}) {
    return {
        type: "tool_call",
        content: "",
        message: "",
        isChunk: true,
        isDone: false,
        meta: {
            callId,
            toolName,
            args,
            agentKey,
            agentName
        }
    };
}

function createToolResultSegment({
    callId,
    toolName,
    toolResultStr = "",
    agentKey = null,
    agentName = null
}) {
    return {
        type: "tool_result",
        content: toolResultStr,
        message: toolResultStr,
        isChunk: true,
        isDone: true,
        meta: {
            callId,
            toolName,
            agentKey,
            agentName
        }
    };
}

function createWarningSegment({
    message = "",
    tone = "serious",
    agentKey = null,
    agentName = null
}) {
    return {
        type: "warning",
        content: message,
        message,
        tone,
        isChunk: true,
        isDone: true,
        isFinal: false,
        meta: { agentKey, agentName }
    };
}

function createErrorSegment({
    message = "",
    tone = "serious",
    meta = {}
}) {
    return {
        type: "error",
        content: message,
        message,
        tone,
        isChunk: true,
        isDone: true,
        isFinal: true,
        meta
    };
}

module.exports = {
    createThoughtSegment,
    createTextSegment,
    createSwarmStepSegment,
    createToolCallSegment,
    createToolResultSegment,
    createWarningSegment,
    createErrorSegment
};