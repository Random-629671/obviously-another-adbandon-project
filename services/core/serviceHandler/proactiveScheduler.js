const log = require('../../../utils/core/logger.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const stateManager = require('../../session/stateManager.js');

let isUserSent = false;
let timeout = null;
let proactiveTries = 0;

function getLiveConfig() {
    const constants = projectConstantsHandler.getConstantsSync();
    try {
        const state = stateManager.getState();
        if (state && state.config) {
            return state.config;
        }
    } catch (e) {
        log.warn("[ProactiveScheduler] Failed to retrieve live config from stateManager, falling back.", e);
    }
    return {
        waitingTime: 90,
        inactiveWaitTimeMinute: 1,
        provider: constants.defaults?.provider || "gemini",
        proactive: { enabled: false }
    };
}

function scheduleProactiveSignal() {
    const liveConfig = getLiveConfig();
    const constants = projectConstantsHandler.getConstantsSync();
    
    const proactiveConf = liveConfig.proactive || constants.proactive;
    if (!proactiveConf || !proactiveConf.enabled) return;

    const waitMinutes = liveConfig.inactiveWaitTimeMinute || liveConfig.inactive_wait_time_minute || 1;
    const waitingTime = waitMinutes * 60 * 1000;
    const maxTries = proactiveConf.maxTries !== undefined 
        ? proactiveConf.maxTries 
        : (constants.proactive?.maxTries !== undefined ? constants.proactive.maxTries : 3);

    if (proactiveTries <= maxTries) {
        log.info("[ProactiveScheduler] Đặt lịch proactive timeout...");
        proactiveTries++;
        timeout = setTimeout(() => {
            const chatbotService = require('../serviceHandler.js');
            if (!isUserSent) {
                chatbotService.sendMessage(proactiveConf.initPrompt, true);
            } else {
                chatbotService.sendMessage(proactiveConf.idlePrompt, true);
            }
        }, waitingTime);
    }
}

function resetProactiveState() {
    if (timeout) {
        clearTimeout(timeout);
        timeout = null;
    }
    isUserSent = false;
    proactiveTries = 0;
    scheduleProactiveSignal();
}

function onUserMessageSent() {
    if (timeout) {
        clearTimeout(timeout);
        timeout = null;
    }
    proactiveTries = 0;
    isUserSent = true;
    scheduleProactiveSignal();
}

function stopProactiveScheduler() {
    if (timeout) {
        clearTimeout(timeout);
        timeout = null;
    }
    proactiveTries = 0;
    isUserSent = false;
}

module.exports = {
    scheduleProactiveSignal,
    resetProactiveState,
    onUserMessageSent,
    stopProactiveScheduler
};