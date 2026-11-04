// @ts-check
const { ContractViolationError } = require('./contractError');

const DEFAULT_PROJECT_CONSTANTS = Object.freeze({
    typing: Object.freeze({
        speed: 16,
        whitespaceDelay: 5,
        speedMultiplier: 1.2,
        streamRenderRateFps: 16,
        streamRenderIntervalMs: 60,
        streamBufferFlushIntervalMs: 30
    }),
    live2d: Object.freeze({
        amplitudeDivider: 65.0,
        scaleMultiplier: 0.85,
        transitionDelayMs: 310,
        initDelayMs: 1000,
        localModelUrl: '../data/live2d/model.json',
        fallbackCdnUrl: 'https://cdn.jsdelivr.net/gh/guansss/pixi-live2d-display/test/assets/haru/haru_greeter_t03.model3.json'
    }),
    workspace: Object.freeze({
        maxDepth: 4,
        maxFilesPrompt: 150
    }),
    orchestrator: Object.freeze({
        charsPerToken: 4,
        maxToolCallingLoop: 5,
        autoTitleMaxLength: 30,
        fallbackAutoTitle: 'New Conversation',
        fallbackSessionTitle: 'Untitled Chat'
    }),
    mcp: Object.freeze({
        defaultProxyPort: 3001,
        maxWorkspaceMatches: 100,
        protocolVersion: '2024-11-05',
        initRetryAttempts: 40,
        initRetryIntervalMs: 500
    }),
    defaults: Object.freeze({
        provider: 'gemini',
        chatMode: 'neuro',
        model: 'gemini-2.5-flash',
        temperature: 1.0,
        maxTokens: 4096,
        summarizeTemperature: 0.2,
        nvidiaBaseURL: 'https://integrate.api.nvidia.com/v1',
        openaiBaseURL: 'https://api.openai.com/v1'
    })
});

const DEFAULT_APP_CONFIG = Object.freeze({
    waitingTime: 90,
    username: '',
    summaryTime: 6,
    inactiveWaitTimeMinute: 1,
    provider: 'gemini',
    chatMode: 'neuro',
    sendKeybind: 'ctrl_enter',
    titleGeneration: Object.freeze({
        enabled: true,
        provider: 'gemini',
        model: 'gemini-2.5-flash'
    }),
    proactive: Object.freeze({
        enabled: false,
        maxTries: 3,
        initPrompt: 'You loaded on user system but they didn\'t send any message. Try to start the conversation first.',
        idlePrompt: 'User had gone for some time. Try to continue the conversation by continue/change topic or random message based on your persona.'
    }),
    apis: Object.freeze({
        gemini: Object.freeze({ apiKey: '', model: 'gemini-2.5-flash' }),
        openai: Object.freeze({ apiKey: '', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o' }),
        nvidia: Object.freeze({ apiKey: '', baseURL: 'https://integrate.api.nvidia.com/v1', model: 'minimaxai/minimax-m3' })
    }),
    tts: Object.freeze({ enabled: false, model: 'piper' }),
    stt: Object.freeze({ enabled: false }),
    mcpServers: Object.freeze({})
});

/**
 * Kiểm tra tính hợp lệ của AppConfig (Fail-Fast).
 * @param {any} config
 * @returns {Record<string, any>}
 */
function validateAppConfig(config) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new ContractViolationError('AppConfig', 'root', 'non-null object', config);
    }
    const requiredKeys = ['provider', 'chatMode'];
    for (const key of requiredKeys) {
        if (typeof config[key] !== 'string' || config[key].trim() === '') {
            throw new ContractViolationError('AppConfig', key, 'non-empty string', config[key]);
        }
    }
    if (config.apis !== undefined && (typeof config.apis !== 'object' || config.apis === null || Array.isArray(config.apis))) {
        throw new ContractViolationError('AppConfig', 'apis', 'object', config.apis);
    }
    return config;
}

/**
 * Bổ sung giá trị mặc định cho cấu hình ứng dụng an toàn tại gốc.
 * @param {any} raw
 * @returns {Record<string, any>}
 */
function sanitizeAppConfig(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ...DEFAULT_APP_CONFIG };
    }
    return {
        ...DEFAULT_APP_CONFIG,
        ...raw,
        titleGeneration: {
            ...DEFAULT_APP_CONFIG.titleGeneration,
            ...(raw.titleGeneration || {})
        },
        proactive: {
            ...DEFAULT_APP_CONFIG.proactive,
            ...(raw.proactive || {})
        },
        apis: {
            gemini: { ...DEFAULT_APP_CONFIG.apis.gemini, ...(raw.apis?.gemini || {}) },
            openai: { ...DEFAULT_APP_CONFIG.apis.openai, ...(raw.apis?.openai || {}) },
            nvidia: { ...DEFAULT_APP_CONFIG.apis.nvidia, ...(raw.apis?.nvidia || {}) }
        },
        tts: { ...DEFAULT_APP_CONFIG.tts, ...(raw.tts || {}) },
        stt: { ...DEFAULT_APP_CONFIG.stt, ...(raw.stt || {}) },
        mcpServers: { ...(raw.mcpServers || {}) }
    };
}

/**
 * Kiểm tra ModelParams mapping.
 * @param {any} modelParams
 * @returns {Record<string, any>}
 */
function validateModelParams(modelParams) {
    if (!modelParams || typeof modelParams !== 'object' || Array.isArray(modelParams)) {
        throw new ContractViolationError('ModelParams', 'root', 'non-null object', modelParams);
    }
    for (const [modelId, spec] of Object.entries(modelParams)) {
        if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
            throw new ContractViolationError('ModelParams', modelId, 'model spec object', spec);
        }
        if (typeof spec.provider !== 'string') {
            throw new ContractViolationError('ModelParams', `${modelId}.provider`, 'string', spec.provider);
        }
    }
    return modelParams;
}

/**
 * Kiểm tra ProjectConstants.
 * @param {any} constants
 * @returns {Record<string, any>}
 */
function validateProjectConstants(constants) {
    if (!constants || typeof constants !== 'object' || Array.isArray(constants)) {
        throw new ContractViolationError('ProjectConstants', 'root', 'non-null object', constants);
    }
    if (!constants.typing || typeof constants.typing.speed !== 'number') {
        throw new ContractViolationError('ProjectConstants', 'typing.speed', 'number', constants?.typing?.speed);
    }
    return constants;
}

module.exports = {
    DEFAULT_PROJECT_CONSTANTS,
    DEFAULT_APP_CONFIG,
    validateAppConfig,
    sanitizeAppConfig,
    validateModelParams,
    validateProjectConstants
};