// @ts-check

/**
 * Chuẩn hóa đối tượng ChatEnvelope cho tầng kết xuất Bong bóng giao diện (Bubble UI).
 * Tích hợp adapter fallback tự động bọc dữ liệu legacy tham số rời rạc thành ChatEnvelope hợp lệ
 * trước khi thực hiện kiểm tra strict contract.
 * 
 * @param {any} envelope
 * @param {...any} legacyArgs
 * @returns {import('../../../../utils/core/contracts/contractTypes.js').ChatEnvelope}
 */
export function normalizePayload(envelope, ...legacyArgs) {
    let normalizedSource = envelope;

    // Fallback Adapter: Tự động chuyển đổi nếu đầu vào là chuỗi hoặc chữ ký legacy
    if (typeof envelope === 'string') {
        const sender = envelope === 'user' ? 'user' : 'bot';
        const rawContent = legacyArgs[0] !== undefined ? legacyArgs[0] : '';
        const content = typeof rawContent === 'string' ? rawContent : (rawContent != null ? String(rawContent) : '');
        const tone = typeof legacyArgs[1] === 'string' ? legacyArgs[1] : 'neutral';
        const thoughts = typeof legacyArgs[2] === 'string' ? legacyArgs[2] : '';
        const turnIndex = legacyArgs[3] !== undefined ? legacyArgs[3] : null;
        const attachments = Array.isArray(legacyArgs[4]) ? legacyArgs[4] : [];
        const isError = content.startsWith('[ERROR]');

        normalizedSource = {
            id: `legacy_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            type: isError ? 'error' : 'text',
            content,
            tone: isError ? 'serious' : tone,
            meta: {
                sender,
                turnIndex,
                thoughts,
                attachments,
                isError
            }
        };
    }

    if (!normalizedSource || typeof normalizedSource !== 'object' || Array.isArray(normalizedSource)) {
        throw new TypeError('[payloadNormalizer] Invalid ChatEnvelope: payload must be a non-null object.');
    }

    const type = normalizedSource.type || 'text';
    const content = typeof normalizedSource.content === 'string' ? normalizedSource.content : (normalizedSource.message || '');

    const meta = (normalizedSource.meta && typeof normalizedSource.meta === 'object' && !Array.isArray(normalizedSource.meta))
        ? { ...normalizedSource.meta }
        : {};

    const isError = Boolean(type === 'error' || meta.isError === true || meta.type === 'error' || (typeof content === 'string' && content.startsWith('[ERROR]')));

    // Bảo toàn kiểu envelope đặc thù: Không bao giờ ép 'tool_result', 'tool_call', 'swarm_step', 'thought' thành 'error'
    const preserveTypes = ['tool_result', 'tool_call', 'swarm_step', 'thought'];
    const resolvedType = (isError && !preserveTypes.includes(type)) ? 'error' : type;

    return {
        id: normalizedSource.id || `env_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        type: /** @type {import('../../../../utils/core/contracts/contractTypes.js').EnvelopeType} */ (resolvedType),
        content,
        tone: normalizedSource.tone || (isError ? 'serious' : 'neutral'),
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