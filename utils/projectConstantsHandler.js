/**
 * utils/projectConstantsHandler.js
 * Quản lý nạp hằng số dự án tập trung lên RAM, hỗ trợ phục hồi mặc định an toàn.
 */

const fs = require('fs-extra');
const path = require('path');
const log = require('./logger');

const CONSTANTS_PATH = path.join(__dirname, '../data/projectConstants.json');

const DEFAULT_CONSTANTS = {
    defaults: { temperature: 1.0, maxTokens: 4096 },
    typing: { speed: 16, whitespaceDelay: 5, speedMultiplier: 1.2, streamRenderIntervalMs: 60 },
    live2d: { initDelayMs: 1000, transitionDelayMs: 310, scaleMultiplier: 0.85, amplitudeDivider: 65.0 }
};

let cachedConstants = null;

async function ensureConstantsFile() {
    try {
        if (!await fs.pathExists(CONSTANTS_PATH)) {
          log.alert("Failed to read projectConstants.json.");
          return null;
        }
    } catch (error) {
        log.alert("Error ensuring projectConstants.json", error);
    }
}

async function loadConstants() {
    await ensureConstantsFile();
    try {
        cachedConstants = await fs.readJson(CONSTANTS_PATH);
    } catch (error) {
        log.alert("Failed to read projectConstants.json, using fallback.", error);
        cachedConstants = DEFAULT_CONSTANTS;
    }
    return cachedConstants;
}

function getConstantsSync() {
    if (cachedConstants) return cachedConstants;
    try {
        if (fs.existsSync(CONSTANTS_PATH)) {
            cachedConstants = fs.readJsonSync(CONSTANTS_PATH);
            return cachedConstants;
        }
    } catch (e) {
        log.warn("Using inline default constants due to load error.");
    }
    return DEFAULT_CONSTANTS;
}

module.exports = {
    loadConstants,
    getConstantsSync,
    ensureConstantsFile
};
