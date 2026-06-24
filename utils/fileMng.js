const fs = require('fs-extra');
const path = require('path');
const log = require('./logger.js');

const DATA_PATH = path.join(__dirname, '../data');
const PROMPT_PATH = path.join(DATA_PATH, 'prompt'); 
const HISTORY_SESSION_PATH = path.join(DATA_PATH, 'history');
const HISTORY_LITE_PATH = path.join(PROMPT_PATH, 'history_lite.json');
const INTEREST_PATH = path.join(PROMPT_PATH, 'interest.json');
const PERSONA_PATH = path.join(PROMPT_PATH, 'persona.json');
const MODEL_PARAMS_PATH = path.join(DATA_PATH, 'model_param.json');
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

function formatDate() {
    const date = new Date();
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
}

function formatTime(time = new Date()) {
    return `${time.getHours().toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}:${time.getSeconds().toString().padStart(2, '0')}`;
}

async function getConfigFiles() {
    await fs.ensureDir(PROMPT_PATH);
    return ['persona.json', 'interest.json', 'config.json', 'model_param.json'];
}

async function readConfigFile(filename) {
    let filePath;
    if (filename === 'config.json') {
        filePath = CONFIG_PATH;
    } else if (filename === 'model_param.json') {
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
    } else if (filename === 'model_param.json') {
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

async function initSessionHistory(sessionId, modelParam = {}, systemInstruction = "", filename = null) {
    await fs.ensureDir(HISTORY_SESSION_PATH);
    
    if (filename) {
        currentSessionHistoryPath = path.join(HISTORY_SESSION_PATH, filename);
    } else {
        const today = formatDate();
        const now = new Date();
        const hours = now.getHours().toString().padStart(2, '0');
        const minutes = now.getMinutes().toString().padStart(2, '0');
        const seconds = now.getSeconds().toString().padStart(2, '0');
        const timestampStr = `${hours}-${minutes}-${seconds}`;
        
        // Định dạng mới không còn tiền tố history_ và tích hợp giờ giấc thực tế
        currentSessionHistoryPath = path.join(HISTORY_SESSION_PATH, `${today}_${timestampStr}_${sessionId}.json`);
    }
    
    if (!await fs.pathExists(currentSessionHistoryPath)) {
        const initialStructure = {
            modelParam,
            systemInstruction,
            turns: []
        };
        await fs.writeJson(currentSessionHistoryPath, initialStructure, { spaces: 2 });
    }
    log.info(`Active session path registered to: ${currentSessionHistoryPath}`);
}

async function appendTurnToSession(sessionId, turn) {
    let filePath = currentSessionHistoryPath;
    if (!filePath) {
        const today = formatDate();
        const now = new Date();
        const hours = now.getHours().toString().padStart(2, '0');
        const minutes = now.getMinutes().toString().padStart(2, '0');
        const seconds = now.getSeconds().toString().padStart(2, '0');
        const timestampStr = `${hours}-${minutes}-${seconds}`;
        filePath = path.join(HISTORY_SESSION_PATH, `${today}_${timestampStr}_${sessionId}.json`);
        currentSessionHistoryPath = filePath;
    }
    try {
        await fs.ensureDir(HISTORY_SESSION_PATH);
        const data = await readJsonSafely(filePath, { modelParam: {}, systemInstruction: "", turns: [] });
        data.turns.push(turn);
        await fs.writeJson(filePath, data, { spaces: 2 });
    } catch (error) {
        log.alert('Error writing turn to session history:', error);
    }
}

async function readHistorySession(filenameOrId) {
    let filePath;
    if (filenameOrId.endsWith('.json')) {
        filePath = path.join(HISTORY_SESSION_PATH, filenameOrId);
    } else {
        // Nếu truyền sessionId thô, kiểm tra xem có khớp với session hiện tại hay không
        // Nó đ :D
        // There are smt wrong in this func, mostly bc the id broke
        // I should add bunch of log but nah
        if (currentSessionHistoryPath && filenameOrId === path.basename(currentSessionHistoryPath, '.json').split('_').pop()) {
            filePath = currentSessionHistoryPath;
        } else {
            try {
                const files = await fs.readdir(HISTORY_SESSION_PATH);
                const matchedFile = files.find(f => f.includes(filenameOrId) && f.endsWith('.json'));
                if (matchedFile) {
                    filePath = path.join(HISTORY_SESSION_PATH, matchedFile);
                } else {
                    const today = formatDate();
                    filePath = path.join(HISTORY_SESSION_PATH, `${today}_${filenameOrId}.json`);
                }
            } catch (e) {
                const today = formatDate();
                filePath = path.join(HISTORY_SESSION_PATH, `${today}_${filenameOrId}.json`);
            }
        }
    }
    return readJsonSafely(filePath);
}

async function getHistorySessions() {
    try {
        if (!await fs.pathExists(HISTORY_SESSION_PATH)) return [];
        const files = await fs.readdir(HISTORY_SESSION_PATH);
        // Hỗ trợ lọc cả file cũ (history_...) lẫn file mới (YYYY-MM-DD_...)
        const historyFiles = files.filter(file => {
            return (file.startsWith('history_') || /^\d{4}-\d{2}-\d{2}/.test(file)) && file.endsWith('.json');
        });
        // Sắp xếp tăng dần theo bảng chữ cái (giúp phân loại thời gian chuẩn xác nhất)
        return historyFiles.sort();
    } catch (error) {
        log.alert('Error getting history sessions:', error);
        return [];
    }
}

async function readFullHistory(today) {
    try {
        if (!await fs.pathExists(HISTORY_SESSION_PATH)) return [];
        const files = (await fs.readdir(HISTORY_SESSION_PATH))
            .filter(file => (file.startsWith(`history_${today}_`) || file.startsWith(`${today}_`)) && file.endsWith('.json'))
            .map(file => path.join(HISTORY_SESSION_PATH, file));

        let fullHistory = [];
        for (const file of files) {
            const data = await fs.readJson(file);
            if (data && data.turns) {
                const turnsWithTimestamp = data.turns.map(turn => ({
                    role: turn.role,
                    text: turn.text,
                    timestamp: turn.createTime,
                    isThought: turn.isThought
                }));
                fullHistory = fullHistory.concat(turnsWithTimestamp);
            }
        }
        return fullHistory.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    } catch (error) {
        log.alert('Error loading cumulative daily history files:', error);
        return [];
    }
}

async function readGlobalHistory() {
    try {
        if (!await fs.pathExists(HISTORY_SESSION_PATH)) return [];
        const files = (await fs.readdir(HISTORY_SESSION_PATH))
            .filter(file => (file.startsWith('history_') || /^\d{4}-\d{2}-\d{2}/.test(file)) && file.endsWith('.json'))
            .map(file => path.join(HISTORY_SESSION_PATH, file));

        let fullHistory = [];
        for (const file of files) {
            const data = await fs.readJson(file);
            if (data && data.turns) {
                const base = path.basename(file, '.json');
                const parts = base.split('_');
                const sessionId = parts[parts.length - 1] || 'unknown';
                
                const formattedTurns = data.turns.map(turn => ({
                    role: turn.role === 'model' ? 'model' : 'user',
                    text: turn.text,
                    timestamp: turn.createTime,
                    sessionId: sessionId,
                    isThought: turn.isThought
                }));
                fullHistory = fullHistory.concat(formattedTurns);
            }
        }
        return fullHistory.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    } catch (error) {
        log.alert('Error loading global session database:', error);
        return [];
    }
}

module.exports = {
    initSessionHistory,
    appendTurnToSession,
    readHistorySession,
    getHistorySessions,
    readFullHistory,
    readGlobalHistory,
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
    formatDate,
    formatTime,
    getConfigFiles,
    readConfigFile,
    writeConfigFile
};