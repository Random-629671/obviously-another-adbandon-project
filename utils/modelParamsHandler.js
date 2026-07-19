const fs = require('fs-extra');
const path = require('path');
const log = require('./logger');
const projectConstantsHandler = require('./projectConstantsHandler');

const MODEL_PARAMS_PATH = path.join(__dirname, '../data/model_param.json');

let cachedParams = null;
let initPromise = null;

async function ensureModelParamsFile() {
    const constants = projectConstantsHandler.getConstantsSync();
    
    // Tận dụng cấu hình fallback mặc định từ Constants [H]
    const defaultParams = {
        "minimaxai/minimax-m3": {
            "capacity": {
                "isNativeTools": true,
                "isMultimodal": true,
                "reasoningPath": "choices.0.message.reasoning_content"
            },
            "params": {
                "temperature": constants.defaults?.temperature || 1.0,
                "top_p": 0.95,
                "max_tokens": 16384,
                "chat_template_kwargs": {
                    "thinking_mode": "enabled"
                }
            }
        },
        "gemini-2.5-flash": {
            "capacity": {
                "isNativeTools": true,
                "isMultimodal": true,
                "reasoningPath": ""
            },
            "params": {
                "temperature": "remove",
                "max_tokens": constants.defaults?.maxTokens || 65536
            }
        }
    };

    try {
        if (!await fs.pathExists(MODEL_PARAMS_PATH)) {
            await fs.outputJson(MODEL_PARAMS_PATH, defaultParams, { spaces: 2 });
            log.info("Default model_param.json successfully initialized.");
        }
    } catch (error) {
        log.alert("Error ensuring model_param.json", error);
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