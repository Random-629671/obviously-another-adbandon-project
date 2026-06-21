const fs = require('fs-extra');
const path = require('path');
const log = require('./logger.js');

const DATA_PATH = path.join(__dirname, '../data');
const PROMPT_PATH = path.join(DATA_PATH, 'prompt'); 
const HISTORY_SESSION_PATH = path.join(DATA_PATH, 'history');
const HISTORY_LITE_PATH = path.join(PROMPT_PATH, 'history_lite.json');
const INTEREST_PATH = path.join(PROMPT_PATH, 'interest.json');
const PERSONA_PATH = path.join(PROMPT_PATH, 'persona.json');
const MODEL_PARAMS_PATH = path.join(DATA_PATH, 'model/model_param.json');
const CONFIG_PATH = path.join(__dirname, '../config.json');

let currentSessionHistoryPath = null;

async function readJsonSafely(filePath, defaultValue = null) {
    try {
        if (await fs.pathExists(filePath)) {
            return await fs.readJson(filePath);
        }
        return defaultValue;
    } catch (error) {
        log.alert(`Error reading JSON file at ${filePath}`, error);
        return defaultValue;
    }
}

async function writeJsonSafely(filePath, data) {
    try {
        await fs.outputJson(filePath, data, { spaces: 2 });
        return { success: true };
    } catch (error) {
        log.alert(`Error writing JSON file at ${filePath}`, error);
        return { success: false, error: error.message };
    }
}

function formatDate(date = new Date()) {
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
}

function formatTime(time = new Date()) {
    return `${time.getHours().toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}:${time.getSeconds().toString().padStart(2, '0')}`;
}

async function getConfigFiles() {
    await fs.ensureDir(PROMPT_PATH);
    // Bổ sung model_params.json vào danh sách hiển thị trên Giao diện cấu hình UI
    return ['persona.json', 'interest.json', 'config.json', 'model_param.json'];
}

async function readConfigFile(filename) {
    let filePath;
    if (filename === 'config.json') {
        filePath = CONFIG_PATH;
    } else if (filename === 'model_param.json') { // <--- XỬ LÝ ĐƯỜNG DẪN MÔ HÌNH
        filePath = MODEL_PARAMS_PATH;
    } else {
        filePath = path.join(PROMPT_PATH, filename);
    }
    return readJsonSafely(filePath);
}

async function writeConfigFile(filename, data) {
    let filePath;
    if (filename === 'config.json') {
        filePath = CONFIG_PATH;
    } else if (filename === 'model_param.json') { // <--- XỬ LÝ ĐƯỜNG DẪN MÔ HÌNH
        filePath = MODEL_PARAMS_PATH;
    } else {
        filePath = path.join(PROMPT_PATH, filename);
    }
    
    const result = await writeJsonSafely(filePath, data);
    if (result.success) {
        log.info(`Configuration updated: ${filename}`);
    }
    return result;
}

function setCurrentSessionHistoryPath(sessionId) {
    const today = formatDate();
    currentSessionHistoryPath = path.join(HISTORY_SESSION_PATH, `history_${today}_${sessionId}.jsonl`);
    log.info(`Active session path registered to: ${currentSessionHistoryPath}`);
}

async function appendMessageToHistory(message) {
    if (!currentSessionHistoryPath) {
        log.alert('Current session path not registered.');
        return;
    }
    try {
        await fs.ensureDir(HISTORY_SESSION_PATH);
        await fs.appendFile(currentSessionHistoryPath, JSON.stringify(message) + '\n');
    } catch (error) {
        log.alert('Error writing log to session history:', error);
    }
}

async function readFullHistory(today) {
    try {
        if (!await fs.pathExists(HISTORY_SESSION_PATH)) return [];
        const files = (await fs.readdir(HISTORY_SESSION_PATH))
            .filter(file => file.startsWith(`history_${today}_`) && file.endsWith('.jsonl'))
            .map(file => path.join(HISTORY_SESSION_PATH, file));

        let fullHistory = [];
        for (const file of files) {
            if (await fs.pathExists(file)) {
                const data = await fs.readFile(file, 'utf8');
                fullHistory = fullHistory.concat(data.split('\n').filter(Boolean).map(line => JSON.parse(line)));
            }
        }
        return fullHistory.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    } catch (error) {
        log.alert('Error loading cumulative daily history files:', error);
        return [];
    }
}

async function readFullFullHistory() {
    try {
        if (!await fs.pathExists(HISTORY_SESSION_PATH)) return [];
        const files = (await fs.readdir(HISTORY_SESSION_PATH))
            .filter(file => file.endsWith('.jsonl'))
            .map(file => path.join(HISTORY_SESSION_PATH, file));

        let fullHistory = [];
        for (const file of files) {
            const data = await fs.readFile(file, 'utf8');
            fullHistory = fullHistory.concat(data.split('\n').filter(Boolean).map(line => JSON.parse(line)));
        }
        return fullHistory.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    } catch (error) {
        log.alert('Error loading global session database:', error);
        return [];
    }
}

module.exports = {
    appendMessageToHistory,
    readFullHistory,
    readFullFullHistory,
    writeHistoryLite: (data) => writeJsonSafely(HISTORY_LITE_PATH, data),
    readHistoryLite: () => readJsonSafely(HISTORY_LITE_PATH, {
        overallSummary: "No past conversations yet.",
        overallLastUpdated: new Date(0).toISOString(),
        dailySummaries: []
    }),
    writeInterestData: (data) => writeJsonSafely(INTEREST_PATH, data),
    readInterestData: () => readJsonSafely(INTEREST_PATH, {
        overallInterests: [],
        overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
        overallLastUpdated: new Date(0).toISOString(),
        dailyInterests: []
    }),
    readPersona: () => readJsonSafely(PERSONA_PATH),
    readConfig: () => readJsonSafely(CONFIG_PATH),
    readNotebook: () => readJsonSafely(path.join(PROMPT_PATH, 'notebook.json')),
    readExample: () => {
        try { return require(path.join(PROMPT_PATH, 'example.js')); }
        catch (e) { log.alert('Error reading example structure', e); return null; }
    },
    readFile: async (p, enc = 'utf8') => {
        try { return await fs.readFile(p, enc); }
        catch (e) { return `Error reading file: ${e.message}`; }
    },
    setCurrentSessionHistoryPath,
    formatDate,
    formatTime,
    getConfigFiles,
    readConfigFile,
    writeConfigFile
};