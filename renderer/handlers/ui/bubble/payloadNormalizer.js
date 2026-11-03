/**
 * Chuẩn hóa đối tượng ChatEnvelope cho tầng kết xuất Bong bóng giao diện (Bubble UI).
 * Tuân thủ DoD Phase 3: Đọc trực tiếp envelope.type, envelope.content, envelope.meta.
 * 
 * @param {import('../../../../utils/core/contracts/contractTypes.js').ChatEnvelope|Object} envelope
 * @returns {import('../../../../utils/core/contracts/contractTypes.js').ChatEnvelope}
 */
export function normalizePayload(envelope, ...legacyArgs) {
    if (envelope && typeof envelope === 'object') {
        const type = envelope.type || 'text';
        const content = typeof envelope.content === 'string'
            ? envelope.content
            : (typeof envelope.message === 'string' ? envelope.message : '');
        const meta = (envelope.meta && typeof envelope.meta === 'object' && !Array.isArray(envelope.meta))
            ? { ...envelope.meta }
            : {};

        return {
            id: envelope.id || `env_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            type,
            content,
            tone: envelope.tone || 'neutral',
            meta: {
                sender: meta.sender || 'bot',
                turnIndex: meta.turnIndex !== undefined ? meta.turnIndex : (meta.index !== undefined ? meta.index : null),
                timestamp: meta.timestamp || null,
                thoughts: typeof meta.thoughts === 'string' ? meta.thoughts : '',
                attachments: Array.isArray(meta.attachments) ? meta.attachments : [],
                callId: meta.callId || null,
                toolName: meta.toolName || '',
                args: meta.args || null,
                toolCalls: meta.toolCalls || null,
                toolResult: meta.toolResult || null,
                agentName: meta.agentName || null,
                agentKey: meta.agentKey || null,
                isStepDone: Boolean(meta.isStepDone),
                isError: Boolean(meta.isError || type === 'error'),
                ...meta
            }
        };
    }

    const [legacyMessage, legacyTimestamp, legacyThoughts, legacyIndex, legacyAttachments, legacyCallId, legacyToolCalls, legacyToolResult, legacyMeta] = legacyArgs;
    const sender = typeof envelope === 'string' ? envelope : 'bot';
    
    let resolvedType = 'text';
    if (legacyToolCalls && legacyToolCalls.length > 0) {
        resolvedType = 'tool_call';
    } else if (legacyToolResult) {
        resolvedType = 'tool_result';
    } else if (legacyMeta?.isError || legacyMeta?.type === 'error') {
        resolvedType = 'error';
    } else if (legacyMeta?.isSwarmInternal) {
        resolvedType = 'swarm_step';
    }

    return {
        id: `env_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        type: resolvedType,
        content: typeof legacyMessage === 'string' ? legacyMessage : '',
        tone: 'neutral',
        meta: {
            sender,
            turnIndex: legacyIndex !== undefined ? legacyIndex : null,
            timestamp: legacyTimestamp || null,
            thoughts: typeof legacyThoughts === 'string' ? legacyThoughts : '',
            attachments: Array.isArray(legacyAttachments) ? legacyAttachments : [],
            callId: legacyCallId || legacyToolResult?.id || legacyToolCalls?.[0]?.id || null,
            toolName: legacyToolResult?.name || legacyToolCalls?.[0]?.name || '',
            args: legacyToolCalls?.[0]?.args || null,
            toolCalls: legacyToolCalls || null,
            toolResult: legacyToolResult || null,
            agentKey: legacyMeta?.agentKey || null,
            agentName: legacyMeta?.agentName || null,
            isStepDone: Boolean(legacyMeta?.isStepDone),
            isError: resolvedType === 'error',
            ...(legacyMeta || {})
        }
    };
}