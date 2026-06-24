const fs = require('fs-extra');
const path = require('path');
const log = require('./logger');

const MODEL_PARAMS_PATH = path.join(__dirname, '../data/model_param.json');

// Khai báo bộ nhớ đệm cache để tránh đọc ghi ổ cứng liên tục
let cachedParams = null;

const defaultParams = {
    "minimaxai/minimax-m3": {
        "capacity": {
            "isNativeTools": true,
            "isMultimodal": true,
            "reasoningPath": "choices.0.message.reasoning_content"
        },
        "params": {
            "temperature": 1.0,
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
            "max_tokens": 65536
        }
    }
};

async function ensureModelParamsFile() {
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
    await ensureModelParamsFile();
    try {
        cachedParams = await fs.readJson(MODEL_PARAMS_PATH);
    } catch (error) {
        log.alert("Failed to read model_param.json for caching, falling back to default.", error);
        cachedParams = defaultParams;
    }
}

async function getParams(modelName) {
    if (!cachedParams) {
        await loadParamsToCache();
    }
    return cachedParams[modelName]?.params || { "temperature": 1.0, "max_tokens": 4096 };
}

async function getCapacity(modelName) {
    if (!cachedParams) {
        await loadParamsToCache();
    }
    return cachedParams[modelName]?.capacity || { "isNativeTools": true, "isMultimodal": true, "reasoningPath": "" };
}

/**
 * Hàm giải phóng bộ nhớ đệm cache khi thông số mô hình được người dùng chỉnh sửa và lưu lại
 */
function invalidateCache() {
    cachedParams = null;
    log.info("In-memory model parameters cache invalidated.");
}

module.exports = {
    getParams,
    getCapacity,
    ensureModelParamsFile,
    invalidateCache
};