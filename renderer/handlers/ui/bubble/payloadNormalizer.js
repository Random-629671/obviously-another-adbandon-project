// @ts-check

/**
 * Chuẩn hóa đối tượng ChatEnvelope cho tầng kết xuất Bong bóng giao diện (Bubble UI).
 * Tuân thủ DoD Phase 3.5: Rút gọn chữ ký về 1 tham số ChatEnvelope duy nhất,
 * loại bỏ hoàn toàn legacy fallback 10 tham số và không dò lỗi bằng chuỗi tiền tố.
 * 
 * @param {import('../../../../utils/core/contracts/contractTypes.js').ChatEnvelope|Record<string, any>} envelope
 * @returns {import('../../../../utils/core/contracts/contractTypes.js').ChatEnvelope}
 */
export function normalizePayload(envelope) {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
        throw new TypeError('[payloadNormalizer] Invalid ChatEnvelope: payload must be a non-null object.');
    }

    const type = envelope.type || 'text';
    const content = typeof envelope.content === 'string'
        ? envelope.content
        : (typeof envelope.message === 'string' ? envelope.message : '');

    const meta = (envelope.meta && typeof envelope.meta === 'object' && !Array.isArray(envelope.meta))
        ? { ...envelope.meta }
        : {};

    const isError = Boolean(type === 'error' || meta.isError === true || meta.type === 'error');
    const resolvedType = isError ? 'error' : type;

    return {
        id: envelope.id || `env_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        type: /** @type {import('../../../../utils/core/contracts/contractTypes.js').EnvelopeType} */ (resolvedType),
        content,
        tone: envelope.tone || (isError ? 'serious' : 'neutral'),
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
            isError,
            ...meta
        }
    };
}