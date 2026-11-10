// @ts-check

/**
 * Giá trị mặc định chuẩn tắc cho ProjectConstants tại tầng Renderer.
 * Ngăn chặn phân tán fallback (ví dụ: `constants?.typing?.speed || 16`) trên toàn UI.
 */
const DEFAULT_UI_CONSTANTS = Object.freeze({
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
        fallbackCdnUrl: 'https://cdn.jsdelivr.net/gh/guansss/pixi-live2d-display/test/assets/haru/haru_greeter_t03.model3.json',
        defaultMotionGroup: 'idle'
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

/**
 * Singleton Application Context cho Renderer Process
 */
class AppContext {
    constructor() {
        /** @type {string|null} */
        this.currentActiveFilename = null;
        /** @type {string|null} */
        this.lastNormalFilename = null;
        /** @type {string|null} */
        this.lastCodingFilename = null;
        /** @type {number} */
        this.activeSessionTurnsCount = 0;
        /** @type {Record<string, any>} */
        this.projectConstants = { ...DEFAULT_UI_CONSTANTS };
        /** @type {Record<string, any>} */
        this.projectStrings = {};
        /** @type {string} */
        this.currentLang = 'vi';
        /** @type {Record<string, any>} */
        this.chatActions = {};
        /** @type {number} */
        this.typeSessionId = 0;
        /** @type {((audioElement: HTMLAudioElement) => void)|null} */
        this.live2dMouthSyncHook = null;
        /** @type {((tone: string) => void)|null} */
        this.live2dTriggerEmotionHook = null;
        /** @type {any} */
        this.sendMessageCore = null;
    }

    // --- Quản lý Hằng số & Ngôn ngữ ---
    /**
     * @param {Record<string, any>} [constants]
     */
    setProjectConstants(constants) {
        if (!constants || typeof constants !== 'object') {
            this.projectConstants = { ...DEFAULT_UI_CONSTANTS };
            return;
        }
        this.projectConstants = {
            ...DEFAULT_UI_CONSTANTS,
            ...constants,
            typing: {
                ...DEFAULT_UI_CONSTANTS.typing,
                ...(constants.typing || {})
            },
            live2d: {
                ...DEFAULT_UI_CONSTANTS.live2d,
                ...(constants.live2d || {})
            },
            workspace: {
                ...DEFAULT_UI_CONSTANTS.workspace,
                ...(constants.workspace || {})
            },
            orchestrator: {
                ...DEFAULT_UI_CONSTANTS.orchestrator,
                ...(constants.orchestrator || {})
            },
            mcp: {
                ...DEFAULT_UI_CONSTANTS.mcp,
                ...(constants.mcp || {})
            },
            defaults: {
                ...DEFAULT_UI_CONSTANTS.defaults,
                ...(constants.defaults || {})
            }
        };
    }

    getProjectConstants() {
        return this.projectConstants;
    }

    /**
     * @param {Record<string, any>} strings
     * @param {string} [lang]
     */
    setProjectStrings(strings, lang = 'vi') {
        this.currentLang = lang;
        this.projectStrings = strings?.[lang] || strings?.['en'] || strings || {};
    }

    /**
     * @param {string} key
     * @param {...any} args
     * @returns {string}
     */
    getString(key, ...args) {
        if (!this.projectStrings || Object.keys(this.projectStrings).length === 0) {
            return key;
        }
        let val = this.projectStrings[key] || key;
        if (args.length > 0 && typeof val === 'string') {
            for (let i = 0; i < args.length; i++) {
                val = val.replace(new RegExp(`\\{${i}\\}`, 'g'), String(args[i]));
            }
        }
        return val;
    }

    // --- Quản lý Phiên Hoạt Động (Active Session) ---
    /**
     * @param {string|null} filename
     */
    setActiveFilename(filename) {
        this.currentActiveFilename = filename || null;
    }

    getActiveFilename() {
        return this.currentActiveFilename;
    }

    /**
     * @param {string|null} filename
     */
    setLastNormalFilename(filename) {
        this.lastNormalFilename = filename || null;
    }

    getLastNormalFilename() {
        return this.lastNormalFilename;
    }

    /**
     * @param {string|null} filename
     */
    setLastCodingFilename(filename) {
        this.lastCodingFilename = filename || null;
    }

    getLastCodingFilename() {
        return this.lastCodingFilename;
    }

    // --- Quản lý Chỉ số Turns trong Session ---
    /**
     * @param {number} count
     */
    setActiveSessionTurnsCount(count) {
        this.activeSessionTurnsCount = typeof count === 'number' ? count : 0;
    }

    getActiveSessionTurnsCount() {
        return this.activeSessionTurnsCount;
    }

    getNextTurnIndex() {
        const idx = this.activeSessionTurnsCount;
        this.activeSessionTurnsCount += 1;
        return idx;
    }

    // --- Quản lý Phiên Hiệu Ứng Gõ Chữ (Typewriter Session ID) ---
    getNextTypeSessionId() {
        this.typeSessionId += 1;
        return this.typeSessionId;
    }

    getTypeSessionId() {
        return this.typeSessionId;
    }

    // --- Quản lý Thao Tác Hội Thoại (Chat Actions) ---
    /**
     * @param {Record<string, any>} actions
     */
    setChatActions(actions) {
        this.chatActions = actions || {};
    }

    getChatActions() {
        return this.chatActions;
    }

    // --- Quản lý Khẩu hình & Cảm xúc Live2D ---
    /**
     * @param {Object} [param0]
     * @param {((audioElement: HTMLAudioElement) => void)} [param0.mouthSync]
     * @param {((tone: string) => void)} [param0.triggerEmotion]
     */
    registerLive2dHooks({ mouthSync, triggerEmotion } = {}) {
        if (typeof mouthSync === 'function') {
            this.live2dMouthSyncHook = mouthSync;
        }
        if (typeof triggerEmotion === 'function') {
            this.live2dTriggerEmotionHook = triggerEmotion;
        }
    }

    /**
     * @param {HTMLAudioElement} audioElement
     */
    syncLive2dMouth(audioElement) {
        if (typeof this.live2dMouthSyncHook === 'function') {
            this.live2dMouthSyncHook(audioElement);
        }
    }

    /**
     * @param {string} tone
     */
    triggerLive2DEmotion(tone) {
        if (typeof this.live2dTriggerEmotionHook === 'function') {
            this.live2dTriggerEmotionHook(tone);
        }
    }
}

export const appContext = new AppContext();

/**
 * @param {string} key
 * @param {...any} args
 * @returns {string}
 */
export const getString = (key, ...args) => appContext.getString(key, ...args);