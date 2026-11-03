const { ContractViolationError } = require('./contractError');
const { VALID_EMOTION_TONES } = require('./envelopeContract');

/**
 * @type {ReadonlyArray<import('./contractTypes').AttachmentType>}
 */
const VALID_ATTACHMENT_TYPES = Object.freeze(['image', 'video', 'text']);

/**
 * @type {ReadonlyArray<import('./contractTypes').SenderRole>}
 */
const VALID_SENDER_ROLES = Object.freeze(['user', 'assistant', 'system']);

/**
 * Kiểm tra tính hợp lệ của AttachmentRecord.
 * @param {any} att
 * @returns {import('./contractTypes').AttachmentRecord}
 */
function validateAttachment(att) {
    if (!att || typeof att !== 'object' || Array.isArray(att)) {
        throw new ContractViolationError('AttachmentRecord', 'root', 'non-null object', att);
    }
    if (typeof att.id !== 'string' || att.id.trim() === '') {
        throw new ContractViolationError('AttachmentRecord', 'id', 'non-empty string', att.id);
    }
    if (!VALID_ATTACHMENT_TYPES.includes(att.type)) {
        throw new ContractViolationError('AttachmentRecord', 'type', VALID_ATTACHMENT_TYPES.join(' | '), att.type);
    }
    if (typeof att.name !== 'string' || att.name.trim() === '') {
        throw new ContractViolationError('AttachmentRecord', 'name', 'non-empty string', att.name);
    }
    if (att.path !== null && typeof att.path !== 'string') {
        throw new ContractViolationError('AttachmentRecord', 'path', 'string | null', att.path);
    }
    if (typeof att.mimeType !== 'string' || att.mimeType.trim() === '') {
        throw new ContractViolationError('AttachmentRecord', 'mimeType', 'non-empty string', att.mimeType);
    }
    if (att.data !== null && typeof att.data !== 'string') {
        throw new ContractViolationError('AttachmentRecord', 'data', 'string | null', att.data);
    }
    if (att.previewUrl !== null && typeof att.previewUrl !== 'string') {
        throw new ContractViolationError('AttachmentRecord', 'previewUrl', 'string | null', att.previewUrl);
    }
    if (att.frames !== null && !Array.isArray(att.frames)) {
        throw new ContractViolationError('AttachmentRecord', 'frames', 'string[] | null', att.frames);
    }
    return att;
}

/**
 * Tạo mới đối tượng AttachmentRecord chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').AttachmentRecord}
 */
function createAttachment({
    id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type,
    name,
    path = null,
    mimeType = 'application/octet-stream',
    data = null,
    previewUrl = null,
    frames = null
}) {
    const attachment = {
        id: String(id),
        type,
        name: String(name || 'attachment'),
        path: path ? String(path) : null,
        mimeType: String(mimeType),
        data: data ? String(data) : null,
        previewUrl: previewUrl ? String(previewUrl) : null,
        frames: Array.isArray(frames) ? [...frames] : null
    };
    return validateAttachment(attachment);
}

/**
 * Kiểm tra tính hợp lệ của TurnRecord.
 * @param {any} turn
 * @returns {import('./contractTypes').TurnRecord}
 */
function validateTurn(turn) {
    if (!turn || typeof turn !== 'object' || Array.isArray(turn)) {
        throw new ContractViolationError('TurnRecord', 'root', 'non-null object', turn);
    }
    if (typeof turn.id !== 'string' || turn.id.trim() === '') {
        throw new ContractViolationError('TurnRecord', 'id', 'non-empty string', turn.id);
    }
    if (!VALID_SENDER_ROLES.includes(turn.role)) {
        throw new ContractViolationError('TurnRecord', 'role', VALID_SENDER_ROLES.join(' | '), turn.role);
    }
    if (typeof turn.text !== 'string') {
        throw new ContractViolationError('TurnRecord', 'text', 'string', turn.text);
    }
    if (typeof turn.timestamp !== 'number' || Number.isNaN(turn.timestamp)) {
        throw new ContractViolationError('TurnRecord', 'timestamp', 'valid number', turn.timestamp);
    }
    if (turn.tone !== undefined && !VALID_EMOTION_TONES.includes(turn.tone)) {
        throw new ContractViolationError('TurnRecord', 'tone', VALID_EMOTION_TONES.join(' | '), turn.tone);
    }
    if (turn.thoughts !== undefined && typeof turn.thoughts !== 'string') {
        throw new ContractViolationError('TurnRecord', 'thoughts', 'string', turn.thoughts);
    }
    if (!Array.isArray(turn.attachments)) {
        throw new ContractViolationError('TurnRecord', 'attachments', 'AttachmentRecord[]', turn.attachments);
    }
    turn.attachments.forEach((att, idx) => {
        try {
            validateAttachment(att);
        } catch (err) {
            throw new ContractViolationError('TurnRecord', `attachments[${idx}]`, 'valid AttachmentRecord', att, err.message);
        }
    });
    return turn;
}

/**
 * Tạo mới đối tượng TurnRecord chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').TurnRecord}
 */
function createTurn({
    id = `turn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    role,
    text = '',
    timestamp = Date.now(),
    tone = 'neutral',
    thoughts = '',
    attachments = [],
    toolCalls = [],
    toolResult = null,
    callId = null,
    isError = false,
    meta = {}
}) {
    const turn = {
        id: String(id),
        role,
        text: String(text),
        timestamp: Number(timestamp) || Date.now(),
        tone,
        thoughts: String(thoughts),
        attachments: Array.isArray(attachments) ? attachments.map(createAttachment) : [],
        toolCalls: Array.isArray(toolCalls) ? [...toolCalls] : [],
        toolResult,
        callId: callId ? String(callId) : null,
        isError: Boolean(isError),
        meta: { ...meta }
    };
    return validateTurn(turn);
}

module.exports = {
    VALID_ATTACHMENT_TYPES,
    VALID_SENDER_ROLES,
    validateAttachment,
    createAttachment,
    validateTurn,
    createTurn
};