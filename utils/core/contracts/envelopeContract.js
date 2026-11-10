// @ts-check
const { ContractViolationError } = require('./contractError');

/**
 * @type {ReadonlyArray<import('./contractTypes').EnvelopeType>}
 */
const VALID_ENVELOPE_TYPES = Object.freeze([
    'text',
    'thought',
    'tool_call',
    'tool_result',
    'swarm_step',
    'error',
    'status'
]);

/**
 * @type {ReadonlyArray<import('./contractTypes').EmotionTone>}
 */
const VALID_EMOTION_TONES = Object.freeze([
    'neutral',
    'friendly',
    'excited',
    'curious',
    'playful',
    'empathetic',
    'encouraging',
    'serious',
    'flirty',
    'comforting',
    'frustrated',
    'thinking'
]);

/**
 * Kiểm tra tính hợp lệ của đối tượng ChatEnvelope (Fail-Fast).
 * @param {any} envelope
 * @returns {import('./contractTypes').ChatEnvelope}
 */
function validateEnvelope(envelope) {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
        throw new ContractViolationError('ChatEnvelope', 'root', 'non-null object', envelope);
    }
    if (typeof envelope.id !== 'string' || envelope.id.trim() === '') {
        throw new ContractViolationError('ChatEnvelope', 'id', 'non-empty string', envelope.id);
    }
    if (!VALID_ENVELOPE_TYPES.includes(envelope.type)) {
        throw new ContractViolationError('ChatEnvelope', 'type', VALID_ENVELOPE_TYPES.join(' | '), envelope.type);
    }
    if (typeof envelope.content !== 'string') {
        throw new ContractViolationError('ChatEnvelope', 'content', 'string', envelope.content);
    }
    if (envelope.tone !== undefined && !VALID_EMOTION_TONES.includes(envelope.tone)) {
        throw new ContractViolationError('ChatEnvelope', 'tone', VALID_EMOTION_TONES.join(' | '), envelope.tone);
    }
    if (envelope.meta !== undefined && (typeof envelope.meta !== 'object' || envelope.meta === null || Array.isArray(envelope.meta))) {
        throw new ContractViolationError('ChatEnvelope', 'meta', 'object', envelope.meta);
    }
    return envelope;
}

/**
 * Hàm khởi tạo chuẩn cho ChatEnvelope.
 * @param {Object} params
 * @param {string} [params.id]
 * @param {import('./contractTypes').EnvelopeType} params.type
 * @param {string} [params.content]
 * @param {import('./contractTypes').EmotionTone} [params.tone]
 * @param {Record<string, any>} [params.meta]
 * @returns {import('./contractTypes').ChatEnvelope}
 */
function createEnvelope({
    id = `env_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type,
    content = '',
    tone = 'neutral',
    meta = {}
}) {
    const envelope = {
        id: String(id),
        type,
        content: String(content),
        tone,
        meta: { ...meta }
    };
    return validateEnvelope(envelope);
}

module.exports = {
    VALID_ENVELOPE_TYPES,
    VALID_EMOTION_TONES,
    validateEnvelope,
    createEnvelope
};