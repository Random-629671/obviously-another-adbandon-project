const fs = require('fs-extra');
const path = require('path');
const log = require('../core/logger');

const CONSTANTS_PATH = path.join(__dirname, '../../data/projectConstants.json');

let cachedConstants = null;

async function ensureConstantsFile() {
    try {
        if (!await fs.pathExists(CONSTANTS_PATH)) {
            log.alert("Failed to read projectConstants.json.");
            throw new Error(`projectConstants.json not found at ${CONSTANTS_PATH}`);
        }
    } catch (error) {
        log.alert("Error ensuring projectConstants.json", error);
        throw error;
    }
}

async function loadConstants() {
    await ensureConstantsFile();
    try {
        cachedConstants = await fs.readJson(CONSTANTS_PATH);
    } catch (error) {
        log.alert("Failed to read projectConstants.json.", error);
        throw error;
    }
    return cachedConstants;
}

function getConstantsSync() {
    if (cachedConstants) return cachedConstants;
    if (fs.existsSync(CONSTANTS_PATH)) {
        cachedConstants = fs.readJsonSync(CONSTANTS_PATH);
        return cachedConstants;
    }
    log.alert("projectConstants.json not found or unable to load synchronously.");
    throw new Error(`projectConstants.json not found at ${CONSTANTS_PATH}`);
}

module.exports = {
    loadConstants,
    getConstantsSync,
    ensureConstantsFile
};
