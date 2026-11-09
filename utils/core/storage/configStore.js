const fs = require('fs-extra');
const path = require('path');
const log = require('../logger.js');
const { readJsonSafely, writeJsonSafely } = require('./jsonSafe.js');
const { PROMPT_PATH } = require('./memoryStore.js');
const { syncRuntimeConfig } = require('../../mcp/internal/runtimeConfig.js');

const ROOT_PATH = path.resolve(__dirname, '../../../');
const DATA_PATH = path.join(ROOT_PATH, 'data');
const MODEL_PARAMS_PATH = path.join(DATA_PATH, 'model_param.json');
const CONFIG_PATH = path.join(ROOT_PATH, 'config.json');
const PROJECT_CONSTANTS_PATH = path.join(DATA_PATH, 'projectConstants.json');
const NOTEBOOK_PATH = path.join(DATA_PATH, 'prompt/notebook.json');

const configChangeListeners = new Set();

function onConfigUpdated(listener) {
    if (typeof listener === 'function') {
        configChangeListeners.add(listener);
        return () => configChangeListeners.delete(listener);
    }
    return () => {};
}

function notifyConfigListeners(filename, data) {
    configChangeListeners.forEach(listener => {
        try {
            listener(filename, data);
        } catch (err) {
            log.warn(`[configStore] Listener error on config update (${filename}):`, err);
        }
    });
}

async function getConfigFiles() {
    await fs.ensureDir(PROMPT_PATH);
    return ['persona.json', 'interest.json', 'config.json', 'model_param.json'];
}

function resolveConfigFilePath(filename) {
    if (!filename || typeof filename !== 'string') {
        throw new Error('resolveConfigFilePath: filename must be a non-empty string');
    }

    const trimmed = filename.trim();
    const basename = path.basename(trimmed);

    if (trimmed === 'config.json' || basename === 'config.json') {
        return CONFIG_PATH;
    }
    if (trimmed === 'model_param.json' || basename === 'model_param.json') {
        return MODEL_PARAMS_PATH;
    }
    if (trimmed === 'projectConstants.json' || basename === 'projectConstants.json') {
        return PROJECT_CONSTANTS_PATH;
    }
    if (trimmed === 'notebook.json' || basename === 'notebook.json') {
        return NOTEBOOK_PATH;
    }

    if (trimmed.startsWith('data/') || trimmed.startsWith('data\\')) {
        return path.resolve(ROOT_PATH, trimmed);
    }

    if (path.isAbsolute(trimmed)) {
        return trimmed;
    }

    return path.join(PROMPT_PATH, trimmed);
}

async function readConfigFile(filename) {
    log.debug(`readConfigFile loading: ${filename}`);
    const filePath = resolveConfigFilePath(filename);
    return readJsonSafely(filePath);
}

async function writeConfigFile(filenameOrPayload, maybeData) {
    let filename = filenameOrPayload;
    let data = maybeData;

    if (typeof filenameOrPayload === 'object' && filenameOrPayload !== null) {
        filename = filenameOrPayload.filename;
        data = filenameOrPayload.data;
    }

    log.debug(`writeConfigFile updating: ${filename}`);
    const filePath = resolveConfigFilePath(filename);

    const result = await writeJsonSafely(filePath, data);
    if (result.success) {
        log.info(`Configuration updated: ${filename}`);
        const basename = path.basename(filename);

        if (filename === 'model_param.json' || basename === 'model_param.json') {
            try {
                const modelParamsHandler = require('../../config/modelParamsHandler.js');
                modelParamsHandler.invalidateCache();
            } catch (e) {
                log.warn("Failed to invalidate cache", e);
            }
        }

        if (filename === 'config.json' || basename === 'config.json') {
            try {
                syncRuntimeConfig(data);
            } catch (e) {
                log.warn("[configStore] Failed to sync runtimeConfig on config.json update:", e);
            }
        }

        notifyConfigListeners(filename, data);
    }
    return result;
}

function readConfig() {
    return readJsonSafely(CONFIG_PATH);
}

async function updateConfig(partialConfig) {
    if (!partialConfig || typeof partialConfig !== 'object') {
        return { success: false, error: 'partialConfig must be an object' };
    }
    const currentConfig = (await readConfig()) || {};
    const mergedConfig = { ...currentConfig, ...partialConfig };
    const writeResult = await writeConfigFile('config.json', mergedConfig);
    return {
        success: writeResult.success,
        config: mergedConfig,
        error: writeResult.error
    };
}

async function readFile(p, enc = 'utf8') {
    try {
        return await fs.readFile(p, enc);
    } catch (e) {
        return `Error reading file: ${e.message}`;
    }
}

module.exports = {
    ROOT_PATH,
    DATA_PATH,
    CONFIG_PATH,
    MODEL_PARAMS_PATH,
    PROJECT_CONSTANTS_PATH,
    NOTEBOOK_PATH,
    getConfigFiles,
    readConfigFile,
    writeConfigFile,
    readConfig,
    updateConfig,
    readFile,
    resolveConfigFilePath,
    onConfigUpdated
};