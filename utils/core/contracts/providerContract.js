const { ContractViolationError } = require('./contractError');
const { VALID_EMOTION_TONES } = require('./envelopeContract');

/**
 * Kiểm tra tính hợp lệ của NormalizedToolCall.
 * @param {any} toolCall
 * @returns {import('./contractTypes').NormalizedToolCall}
 */
function validateNormalizedToolCall(toolCall) {
    if (!toolCall || typeof toolCall !== 'object' || Array.isArray(toolCall)) {
        throw new ContractViolationError('NormalizedToolCall', 'root', 'non-null object', toolCall);
    }
    if (typeof toolCall.id !== 'string' || toolCall.id.trim() === '') {
        throw new ContractViolationError('NormalizedToolCall', 'id', 'non-empty string', toolCall.id);
    }
    if (typeof toolCall.name !== 'string' || toolCall.name.trim() === '') {
        throw new ContractViolationError('NormalizedToolCall', 'name', 'non-empty string', toolCall.name);
    }
    if (!toolCall.arguments || typeof toolCall.arguments !== 'object' || Array.isArray(toolCall.arguments)) {
        throw new ContractViolationError('NormalizedToolCall', 'arguments', 'object', toolCall.arguments);
    }
    return toolCall;
}

/**
 * Tạo NormalizedToolCall chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').NormalizedToolCall}
 */
function createNormalizedToolCall({
    id = `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    arguments: args = {}
}) {
    const toolCall = {
        id: String(id),
        name: String(name || ''),
        arguments: args && typeof args === 'object' && !Array.isArray(args) ? { ...args } : {}
    };
    return validateNormalizedToolCall(toolCall);
}

/**
 * Kiểm tra TokenUsage.
 * @param {any} usage
 * @returns {import('./contractTypes').TokenUsage}
 */
function validateTokenUsage(usage) {
    if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
        throw new ContractViolationError('TokenUsage', 'root', 'non-null object', usage);
    }
    const fields = ['promptTokens', 'completionTokens', 'totalTokens'];
    for (const field of fields) {
        if (typeof usage[field] !== 'number' || usage[field] < 0 || Number.isNaN(usage[field])) {
            throw new ContractViolationError('TokenUsage', field, 'non-negative number', usage[field]);
        }
    }
    return usage;
}

/**
 * Tạo TokenUsage chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').TokenUsage}
 */
function createTokenUsage({
    promptTokens = 0,
    completionTokens = 0,
    totalTokens = null
}) {
    const p = Math.max(0, Number(promptTokens) || 0);
    const c = Math.max(0, Number(completionTokens) || 0);
    const t = totalTokens !== null ? Math.max(0, Number(totalTokens) || 0) : p + c;
    const usage = {
        promptTokens: p,
        completionTokens: c,
        totalTokens: t
    };
    return validateTokenUsage(usage);
}

/**
 * Kiểm tra tính hợp lệ của ProviderTurnResult.
 * @param {any} res
 * @returns {import('./contractTypes').ProviderTurnResult}
 */
function validateProviderTurnResult(res) {
    if (!res || typeof res !== 'object' || Array.isArray(res)) {
        throw new ContractViolationError('ProviderTurnResult', 'root', 'non-null object', res);
    }
    if (typeof res.text !== 'string') {
        throw new ContractViolationError('ProviderTurnResult', 'text', 'string', res.text);
    }
    if (typeof res.thoughts !== 'string') {
        throw new ContractViolationError('ProviderTurnResult', 'thoughts', 'string', res.thoughts);
    }
    if (!VALID_EMOTION_TONES.includes(res.tone)) {
        throw new ContractViolationError('ProviderTurnResult', 'tone', VALID_EMOTION_TONES.join(' | '), res.tone);
    }
    if (!Array.isArray(res.toolCalls)) {
        throw new ContractViolationError('ProviderTurnResult', 'toolCalls', 'NormalizedToolCall[]', res.toolCalls);
    }
    res.toolCalls.forEach((call, idx) => {
        try {
            validateNormalizedToolCall(call);
        } catch (err) {
            throw new ContractViolationError('ProviderTurnResult', `toolCalls[${idx}]`, 'valid NormalizedToolCall', call, err.message);
        }
    });
    validateTokenUsage(res.usage);
    return res;
}

/**
 * Tạo mới ProviderTurnResult chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').ProviderTurnResult}
 */
function createProviderTurnResult({
    text = '',
    thoughts = '',
    tone = 'neutral',
    toolCalls = [],
    rawResponse = null,
    usage = {},
    finishReason = 'stop'
}) {
    const result = {
        text: String(text),
        thoughts: String(thoughts),
        tone: VALID_EMOTION_TONES.includes(tone) ? tone : 'neutral',
        toolCalls: Array.isArray(toolCalls) ? toolCalls.map(createNormalizedToolCall) : [],
        rawResponse,
        usage: createTokenUsage(usage),
        finishReason: String(finishReason || 'stop')
    };
    return validateProviderTurnResult(result);
}

module.exports = {
    validateNormalizedToolCall,
    createNormalizedToolCall,
    validateTokenUsage,
    createTokenUsage,
    validateProviderTurnResult,
    createProviderTurnResult
};