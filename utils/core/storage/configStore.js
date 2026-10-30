const fs = require('fs-extra');
const path = require('path');
const log = require('../logger.js');
const { readJsonSafely, writeJsonSafely } = require('./jsonSafe.js');
const { PROMPT_PATH } = require('./memoryStore.js');

const DATA_PATH = path.join(__dirname, '../../../data');
const MODEL_PARAMS_PATH = path.join(DATA_PATH, 'model_param.json');
const CONFIG_PATH = path.join(__dirname, '../../../config.json');

async function getConfigFiles() {
    await fs.ensureDir(PROMPT_PATH);
    return ['persona.json', 'interest.json', 'config.json', 'model_param.json'];
}

function resolveConfigFilePath(filename) {
    if (filename === 'config.json') return CONFIG_PATH;
    if (filename === 'model_param.json') return MODEL_PARAMS_PATH;
    return path.join(PROMPT_PATH, filename);
}

async function readConfigFile(filename) {
    log.debug(`readConfigFile loading: ${filename}`);
    const filePath = resolveConfigFilePath(filename);
    return readJsonSafely(filePath);
}

async function writeConfigFile(filenameOrPayload, maybeData) {
    let filename = filenameOrPayload;
    let data = maybeData;

    // Hỗ trợ cả 2 chuẩn gọi: writeConfigFile('config.json', data) hoặc writeConfigFile({ filename: 'config.json', data })
    if (typeof filenameOrPayload === 'object' && filenameOrPayload !== null) {
        filename = filenameOrPayload.filename;
        data = filenameOrPayload.data;
    }

    log.debug(`writeConfigFile updating: ${filename}`);
    const filePath = resolveConfigFilePath(filename);
    
    const result = await writeJsonSafely(filePath, data);
    if (result.success) {
        log.info(`Configuration updated: ${filename}`);
        if (filename === 'model_param.json') {
            try {
                const modelParamsHandler = require('../../config/modelParamsHandler.js');
                modelParamsHandler.invalidateCache();
            } catch (e) {
                log.warn("Failed to invalidate cache", e);
            }
        }
    }
    return result;
}

function readConfig() {
    return readJsonSafely(CONFIG_PATH);
}

async function readFile(p, enc = 'utf8') {
    try {
        return await fs.readFile(p, enc);
    } catch (e) {
        return `Error reading file: ${e.message}`;
    }
}

module.exports = {
    CONFIG_PATH,
    MODEL_PARAMS_PATH,
    getConfigFiles,
    readConfigFile,
    writeConfigFile,
    readConfig,
    readFile
};