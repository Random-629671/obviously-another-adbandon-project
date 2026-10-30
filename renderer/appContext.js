/**
 * Singleton Application Context cho Renderer Process
 */
class AppContext {
    constructor() {
        this.currentActiveFilename = null;
        this.lastNormalFilename = null;
        this.lastCodingFilename = null;
        this.activeSessionTurnsCount = 0;
        this.projectConstants = {};
        this.projectStrings = {};
        this.currentLang = 'vi';
        this.chatActions = {};
        this.typeSessionId = 0;
        this.live2dMouthSyncHook = null;
        this.live2dTriggerEmotionHook = null;
        this.sendMessageCore = null;
    }

    // --- Quản lý Hằng số & Ngôn ngữ ---
    setProjectConstants(constants) {
        this.projectConstants = constants || {};
    }

    getProjectConstants() {
        return this.projectConstants;
    }

    setProjectStrings(strings, lang = 'vi') {
        this.currentLang = lang;
        this.projectStrings = strings?.[lang] || strings?.['en'] || strings || {};
    }

    getString(key, ...args) {
        if (!this.projectStrings || Object.keys(this.projectStrings).length === 0) {
            return key;
        }
        let val = this.projectStrings[key] || key;
        if (args.length > 0 && typeof val === 'string') {
            for (let i = 0; i < args.length; i++) {
                val = val.replace(new RegExp(`\\{${i}\\}`, 'g'), args[i]);
            }
        }
        return val;
    }

    // --- Quản lý Phiên Hoạt Động (Active Session) ---
    setActiveFilename(filename) {
        this.currentActiveFilename = filename || null;
    }

    getActiveFilename() {
        return this.currentActiveFilename;
    }

    setLastNormalFilename(filename) {
        this.lastNormalFilename = filename || null;
    }

    getLastNormalFilename() {
        return this.lastNormalFilename;
    }

    setLastCodingFilename(filename) {
        this.lastCodingFilename = filename || null;
    }

    getLastCodingFilename() {
        return this.lastCodingFilename;
    }

    // --- Quản lý Chỉ số Turns trong Session ---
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
    setChatActions(actions) {
        this.chatActions = actions || {};
    }

    getChatActions() {
        return this.chatActions;
    }

    // --- Quản lý Khẩu hình & Cảm xúc Live2D ---
    registerLive2dHooks({ mouthSync, triggerEmotion } = {}) {
        if (typeof mouthSync === 'function') {
            this.live2dMouthSyncHook = mouthSync;
        }
        if (typeof triggerEmotion === 'function') {
            this.live2dTriggerEmotionHook = triggerEmotion;
        }
    }

    syncLive2dMouth(audioElement) {
        if (typeof this.live2dMouthSyncHook === 'function') {
            this.live2dMouthSyncHook(audioElement);
        }
    }

    triggerLive2DEmotion(tone) {
        if (typeof this.live2dTriggerEmotionHook === 'function') {
            this.live2dTriggerEmotionHook(tone);
        }
    }
}

export const appContext = new AppContext();
export const getString = (key, ...args) => appContext.getString(key, ...args);