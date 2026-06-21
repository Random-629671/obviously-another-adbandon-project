const fs = require('fs-extra');
const path = require('path');
const log = require('./logger');

const MODEL_PARAMS_PATH = path.join(__dirname, '../data/model/model_param.json');

// Cấu hình mặc định dùng để tự động tạo file nếu chưa tồn tại
const defaultParams = {
    "minimaxai/minimax-m3": {
        "temperature": 1.0,
        "top_p": 0.95,
        "max_tokens": 8192,
        "chat_template_kwargs": {
            "thinking_mode": "enabled"
        }
    },
    "gemini-2.5-flash": {
        "temperature": 1.0,
        "max_tokens": 4096
    },
    "gpt-4o": {
        "temperature": 1.0,
        "max_tokens": 4096
    }
};

async function ensureModelParamsFile() {
    try {
        if (!await fs.pathExists(MODEL_PARAMS_PATH)) {
            await fs.outputJson(MODEL_PARAMS_PATH, defaultParams, { spaces: 2 });
            log.info("Default model_params.json successfully initialized.");
        }
    } catch (error) {
        log.alert("Error ensuring model_params.json", error);
    }
}

/**
 * Lấy tham số cấu hình của một mô hình cụ thể
 * @param {string} modelName - Tên mô hình
 * @returns {Promise<Object>} Cấu hình tham số của mô hình
 */
async function getParams(modelName) {
    await ensureModelParamsFile();
    try {
        const data = await fs.readJson(MODEL_PARAMS_PATH);
        return data[modelName] || {
            "temperature": 1.0,
            "max_tokens": 4096
        };
    } catch (error) {
        log.alert(`Error reading parameters for model ${modelName}`, error);
        return { "temperature": 1.0, "max_tokens": 4096 };
    }
}

module.exports = {
    getParams,
    ensureModelParamsFile
};