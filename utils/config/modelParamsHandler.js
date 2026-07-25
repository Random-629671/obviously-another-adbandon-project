const fs = require('fs-extra');
const path = require('path');
const log = require('../core/logger');
const projectConstantsHandler = require('./projectConstantsHandler');

const MODEL_PARAMS_PATH = path.join(__dirname, '../../data/model_param.json');

let cachedParams = null;
let initPromise = null;

async function ensureModelParamsFile() {
    try {
        if (!await fs.pathExists(MODEL_PARAMS_PATH)) {
            log.alert("Cannot find model_param.json!");
            throw "No model_param.json";
        }
    } catch (error) {
        log.alert("Error ensuring model_param.json", error);
        throw error;
    }
}

async function loadParamsToCache() {
    if (initPromise) {
        await initPromise;
        return;
    }

    initPromise = (async () => {
        await ensureModelParamsFile();
        try {
            cachedParams = await fs.readJson(MODEL_PARAMS_PATH);
        } catch (error) {
            log.alert("Failed to read model_param.json for caching, falling back to empty object.", error);
            cachedParams = {};
        }
    })();

    await initPromise;
}

async function getParams(modelName) {
    if (!cachedParams) {
        await loadParamsToCache();
    }
    const constants = projectConstantsHandler.getConstantsSync();
    return cachedParams[modelName]?.params || { 
        "temperature": constants.defaults?.temperature || 1.0, 
        "max_tokens": constants.defaults?.maxTokens || 4096 
    };
}

async function getCapacity(modelName) {
    if (!cachedParams) {
        await loadParamsToCache();
    }
    return cachedParams[modelName]?.capacity || { "isNativeTools": true, "isMultimodal": true, "reasoningPath": "" };
}

function invalidateCache() {
    cachedParams = null;
    initPromise = null;
    log.info("In-memory model parameters cache invalidated.");
}

module.exports = {
    getParams,
    getCapacity,
    ensureModelParamsFile,
    invalidateCache
};