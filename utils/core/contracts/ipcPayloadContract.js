const { ContractViolationError } = require('./contractError');
const { validateAttachment, createAttachment } = require('./turnContract');

/**
 * @type {ReadonlyArray<import('./contractTypes').MessageSource>}
 */
const VALID_MESSAGE_SOURCES = Object.freeze(['main', 'coding', 'swarm']);

/**
 * @type {ReadonlyArray<import('./contractTypes').SessionActionType>}
 */
const VALID_SESSION_ACTIONS = Object.freeze(['rerun', 'delete', 'branch', 'edit']);

/**
 * Kiểm tra tính hợp lệ của SendMessageRequest.
 * @param {any} req
 * @returns {import('./contractTypes').SendMessageRequest}
 */
function validateSendMessageRequest(req) {
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
        throw new ContractViolationError('SendMessageRequest', 'root', 'non-null object', req);
    }
    if (typeof req.text !== 'string') {
        throw new ContractViolationError('SendMessageRequest', 'text', 'string', req.text);
    }
    if (!Array.isArray(req.attachments)) {
        throw new ContractViolationError('SendMessageRequest', 'attachments', 'AttachmentRecord[]', req.attachments);
    }
    req.attachments.forEach((att, idx) => {
        try {
            validateAttachment(att);
        } catch (err) {
            throw new ContractViolationError('SendMessageRequest', `attachments[${idx}]`, 'valid AttachmentRecord', att, err.message);
        }
    });
    if (req.sessionFilename !== null && typeof req.sessionFilename !== 'string') {
        throw new ContractViolationError('SendMessageRequest', 'sessionFilename', 'string | null', req.sessionFilename);
    }
    if (!VALID_MESSAGE_SOURCES.includes(req.source)) {
        throw new ContractViolationError('SendMessageRequest', 'source', VALID_MESSAGE_SOURCES.join(' | '), req.source);
    }
    return req;
}

/**
 * Tạo mới SendMessageRequest chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').SendMessageRequest}
 */
function createSendMessageRequest({
    text = '',
    attachments = [],
    sessionFilename = null,
    source = 'main',
    meta = {}
}) {
    const req = {
        text: String(text),
        attachments: Array.isArray(attachments) ? attachments.map((att) => (att && att.mimeType ? att : createAttachment(att))) : [],
        sessionFilename: sessionFilename ? String(sessionFilename) : null,
        source,
        meta: { ...meta }
    };
    return validateSendMessageRequest(req);
}

/**
 * Kiểm tra tính hợp lệ của SessionActionRequest.
 * @param {any} req
 * @returns {import('./contractTypes').SessionActionRequest}
 */
function validateSessionActionRequest(req) {
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
        throw new ContractViolationError('SessionActionRequest', 'root', 'non-null object', req);
    }
    if (!VALID_SESSION_ACTIONS.includes(req.action)) {
        throw new ContractViolationError('SessionActionRequest', 'action', VALID_SESSION_ACTIONS.join(' | '), req.action);
    }
    if (typeof req.sessionFilename !== 'string' || req.sessionFilename.trim() === '') {
        throw new ContractViolationError('SessionActionRequest', 'sessionFilename', 'non-empty string', req.sessionFilename);
    }
    if (!Number.isInteger(req.turnIndex) || req.turnIndex < 0) {
        throw new ContractViolationError('SessionActionRequest', 'turnIndex', 'non-negative integer', req.turnIndex);
    }
    if (req.action === 'edit' && typeof req.newText !== 'string') {
        throw new ContractViolationError('SessionActionRequest', 'newText', 'string when action is edit', req.newText);
    }
    return req;
}

/**
 * Tạo mới SessionActionRequest chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').SessionActionRequest}
 */
function createSessionActionRequest({
    action,
    sessionFilename,
    turnIndex,
    newText = null,
    meta = {}
}) {
    const req = {
        action,
        sessionFilename: String(sessionFilename || ''),
        turnIndex: Number(turnIndex),
        newText: newText !== null ? String(newText) : null,
        meta: { ...meta }
    };
    return validateSessionActionRequest(req);
}

/**
 * Kiểm tra tính hợp lệ của CodingMetaUpdateRequest.
 * @param {any} req
 * @returns {import('./contractTypes').CodingMetaUpdateRequest}
 */
function validateCodingMetaUpdateRequest(req) {
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
        throw new ContractViolationError('CodingMetaUpdateRequest', 'root', 'non-null object', req);
    }
    if (typeof req.sessionFilename !== 'string' || req.sessionFilename.trim() === '') {
        throw new ContractViolationError('CodingMetaUpdateRequest', 'sessionFilename', 'non-empty string', req.sessionFilename);
    }
    if (typeof req.workspacePath !== 'string' || req.workspacePath.trim() === '') {
        throw new ContractViolationError('CodingMetaUpdateRequest', 'workspacePath', 'non-empty string', req.workspacePath);
    }
    return req;
}

/**
 * Tạo mới CodingMetaUpdateRequest chuẩn hóa.
 * @param {Object} params
 * @returns {import('./contractTypes').CodingMetaUpdateRequest}
 */
function createCodingMetaUpdateRequest({
    sessionFilename,
    workspacePath,
    codingTask = '',
    meta = {}
}) {
    const req = {
        sessionFilename: String(sessionFilename || ''),
        workspacePath: String(workspacePath || ''),
        codingTask: String(codingTask || ''),
        meta: { ...meta }
    };
    return validateCodingMetaUpdateRequest(req);
}

module.exports = {
    VALID_MESSAGE_SOURCES,
    VALID_SESSION_ACTIONS,
    validateSendMessageRequest,
    createSendMessageRequest,
    validateSessionActionRequest,
    createSessionActionRequest,
    validateCodingMetaUpdateRequest,
    createCodingMetaUpdateRequest
};