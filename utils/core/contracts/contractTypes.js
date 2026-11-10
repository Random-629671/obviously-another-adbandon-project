/**
 * @file contractTypes.js
 * Bộ từ điển kiểu dữ liệu trung tâm của toàn dự án (JSDoc Source of Truth).
 * Tệp này không chứa logic thực thi, đóng vai trò định nghĩa kiểu tĩnh cho IDE và linter.
 */

/**
 * @typedef {'neutral' | 'friendly' | 'excited' | 'curious' | 'playful' | 'empathetic' | 'encouraging' | 'serious' | 'flirty' | 'comforting' | 'frustrated' | 'thinking'} EmotionTone
 */

/**
 * @typedef {'text' | 'thought' | 'tool_call' | 'tool_result' | 'swarm_step' | 'error' | 'status'} EnvelopeType
 */

/**
 * @typedef {'user' | 'assistant' | 'system'} SenderRole
 */

/**
 * @typedef {'main' | 'coding' | 'swarm'} MessageSource
 */

/**
 * @typedef {'rerun' | 'delete' | 'branch' | 'edit'} SessionActionType
 */

/**
 * @typedef {'image' | 'video' | 'text'} AttachmentType
 */

/**
 * @typedef {'gemini' | 'openai' | 'nvidia'} ProviderType
 */

/**
 * @typedef {'normal' | 'neuro'} ChatMode
 */

/**
 * @typedef {Object} TokenUsage
 * @property {number} promptTokens
 * @property {number} completionTokens
 * @property {number} totalTokens
 */

/**
 * @typedef {Object} NormalizedToolCall
 * @property {string} id
 * @property {string} name
 * @property {Record<string, any>} arguments
 */

/**
 * @typedef {Object} ChatEnvelope
 * @property {string} id
 * @property {EnvelopeType} type
 * @property {string} content
 * @property {EmotionTone} tone
 * @property {Record<string, any>} meta
 */

/**
 * @typedef {Object} AttachmentRecord
 * @property {string} id
 * @property {AttachmentType} type
 * @property {string} name
 * @property {string|null} path
 * @property {string} mimeType
 * @property {string|null} data
 * @property {string|null} previewUrl
 * @property {string[]|null} frames
 */

/**
 * @typedef {Object} TurnRecord
 * @property {string} id
 * @property {SenderRole} role
 * @property {string} text
 * @property {number} timestamp
 * @property {EmotionTone} [tone]
 * @property {string} [thoughts]
 * @property {AttachmentRecord[]} attachments
 * @property {NormalizedToolCall[]} [toolCalls]
 * @property {any} [toolResult]
 * @property {string|null} [callId]
 * @property {boolean} [isError]
 * @property {Record<string, any>} [meta]
 */

/**
 * @typedef {Object} SendMessageRequest
 * @property {string} text
 * @property {AttachmentRecord[]} attachments
 * @property {string|null} sessionFilename
 * @property {MessageSource} source
 * @property {Record<string, any>} [meta]
 */

/**
 * @typedef {Object} SessionActionRequest
 * @property {SessionActionType} action
 * @property {string} sessionFilename
 * @property {number} turnIndex
 * @property {string|null} [newText]
 * @property {Record<string, any>} [meta]
 */

/**
 * @typedef {Object} CodingMetaUpdateRequest
 * @property {string} sessionFilename
 * @property {string} workspacePath
 * @property {string} [codingTask]
 * @property {Record<string, any>} [meta]
 */

/**
 * @typedef {Object} ProviderTurnResult
 * @property {string} text
 * @property {string} thoughts
 * @property {EmotionTone} tone
 * @property {NormalizedToolCall[]} toolCalls
 * @property {any} [rawResponse]
 * @property {TokenUsage} usage
 * @property {string} [finishReason]
 */

module.exports = {};