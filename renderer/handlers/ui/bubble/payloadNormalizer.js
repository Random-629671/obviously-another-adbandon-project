export function normalizePayload(sender, message, timestamp, thoughts = "", index = null, attachments = [], callId = null, toolCalls = null, toolResult = null, metadata = null) {
    let payload = {
        type: "text",
        content: "",
        meta: {}
    };

    if (message && typeof message === 'object' && message.type) {
        payload = { ...message };
        if (!payload.meta) payload.meta = {};
    } else {
        payload.content = message || "";

        const hasErrorPrefix = typeof payload.content === 'string' && (
            payload.content.startsWith('[ERROR]') ||
            payload.content.startsWith('[Swarm Error]') ||
            payload.content.startsWith('[Agent Error]') ||
            payload.content.startsWith('⚠️ **[Agent Error]**') ||
            payload.content.startsWith('⚠️ **[Swarm Error]**')
        );

        const isErrorState = !!(
            metadata?.isError ||
            metadata?.type === "error" ||
            payload.meta?.isError ||
            hasErrorPrefix
        );

        // Ưu tiên tool_call và tool_result trước, không bị ghi đè thành error bubble
        if (toolCalls && toolCalls.length > 0) {
            payload.type = "tool_call";
        } else if (toolResult) {
            payload.type = "tool_result";
        } else if (isErrorState) {
            payload.type = "error";
        } else if (metadata?.type === "warning") {
            payload.type = "warning";
        } else if (metadata?.type === "info") {
            payload.type = "info";
        } else if (metadata?.isSwarmInternal) {
            payload.type = "swarm_step";
        } else {
            payload.type = "text";
        }

        payload.meta = {
            callId: callId || toolResult?.id || (toolCalls && toolCalls[0]?.id),
            toolName: toolResult?.name || (toolCalls && toolCalls[0]?.name),
            args: toolCalls && toolCalls[0]?.args,
            agentKey: metadata?.agentKey,
            agentName: metadata?.agentName,
            isStepDone: metadata?.isStepDone || false,
            isError: (payload.type === "error")
        };
    }

    return payload;
}