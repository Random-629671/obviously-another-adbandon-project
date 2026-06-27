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
let activeSessionCache = null;

async function readJsonSafely(filePath, defaultValue = null) {
    log.debug(`readJsonSafely reading from: ${filePath}`);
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
    log.debug(`writeJsonSafely writing to: ${filePath}`);
    try {
        await fs.outputJson(filePath, data, { spaces: 2 });
        return { success: true };
    } catch (error) {
        log.alert(`Error writing JSON file at ${filePath}`, error);
        return { success: false, error: error.message };
    }
}

function formatDate(dateInput) {
    const date = dateInput ? new Date(dateInput) : new Date();
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
}

async function getHistoryIndex() {
    log.debug("getHistoryIndex initiated");
    const indexPath = path.join(HISTORY_SESSION_PATH, 'historyIndex.json');
    await fs.ensureDir(HISTORY_SESSION_PATH);
    
    let indexData = { folders: {}, root: [], titles: {} };
    if (await fs.pathExists(indexPath)) {
        try {
            indexData = await fs.readJson(indexPath);
        } catch (e) {
            log.warn("Failed to parse historyIndex.json, resetting index.", e);
        }
    }
    
    if (!indexData.titles) indexData.titles = {};
    if (!indexData.folders) indexData.folders = {};
    if (!indexData.root) indexData.root = [];
    
    const files = await getHistorySessions();
    const indexedFiles = new Set([
        ...indexData.root,
        ...Object.values(indexData.folders).flat()
    ]);
    
    for (const file of files) {
        if (file !== 'historyIndex.json' && !indexedFiles.has(file)) {
            indexData.root.unshift(file);
        }
        if (file !== 'historyIndex.json' && !indexData.titles[file]) {
            const filePath = path.join(HISTORY_SESSION_PATH, file);
            try {
                const sessionData = await fs.readJson(filePath);
                indexData.titles[file] = sessionData.title || "New Conversation";
            } catch (e) {
                indexData.titles[file] = "New Conversation";
            }
        }
    }
    
    const actualFilesSet = new Set(files);
    indexData.root = indexData.root.filter(f => actualFilesSet.has(f) && f !== 'historyIndex.json');
    for (const folderName in indexData.folders) {
        indexData.folders[folderName] = indexData.folders[folderName].filter(f => actualFilesSet.has(f));
    }
    
    for (const file in indexData.titles) {
        if (!actualFilesSet.has(file)) {
            delete indexData.titles[file];
        }
    }
    
    await fs.writeJson(indexPath, indexData, { spaces: 2 });
    return indexData;
}

async function saveHistoryIndex(data) {
    log.debug("saveHistoryIndex written");
    const indexPath = path.join(HISTORY_SESSION_PATH, 'historyIndex.json');
    return writeJsonSafely(indexPath, data);
}

async function deleteHistorySession(filename) {
    log.debug(`deleteHistorySession physical deletion of: ${filename}`);
    const filePath = path.join(HISTORY_SESSION_PATH, filename);
    try {
        if (await fs.pathExists(filePath)) {
            await fs.remove(filePath);
            
            const indexData = await getHistoryIndex();
            indexData.root = indexData.root.filter(f => f !== filename);
            for (const fName in indexData.folders) {
                indexData.folders[fName] = indexData.folders[fName].filter(f => f !== filename);
            }
            if (indexData.titles) {
                delete indexData.titles[filename];
            }
            await saveHistoryIndex(indexData);

            return { success: true };
        }
        return { success: false, error: 'File not found.' };
    } catch (e) {
        log.alert("Failed to delete history file physically", e);
        return { success: false, error: e.message };
    }
}

async function renameHistorySession(filename, newTitle) {
    log.debug(`renameHistorySession editing title field inside JSON for file: ${filename} -> New Title: ${newTitle}`);
    const filePath = path.join(HISTORY_SESSION_PATH, filename);
    
    try {
        if (await fs.pathExists(filePath)) {
            const sessionData = await fs.readJson(filePath);
            sessionData.title = newTitle;
            await fs.writeJson(filePath, sessionData, { spaces: 2 });
            
            const indexData = await getHistoryIndex();
            if (!indexData.titles) indexData.titles = {};
            indexData.titles[filename] = newTitle;
            await saveHistoryIndex(indexData);
            
            return { success: true, filename, newTitle };
        }
        return { success: false, error: 'File not found.' };
    } catch (e) {
        log.alert("Failed inside renameHistorySession", e);
        return { success: false, error: e.message };
    }
}

async function getConfigFiles() {
    await fs.ensureDir(PROMPT_PATH);
    return ['persona.json', 'interest.json', 'config.json', 'model_param.json'];
}

async function readConfigFile(filename) {
    log.debug(`readConfigFile loading: ${filename}`);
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
    log.debug(`writeConfigFile updating: ${filename}`);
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
        if (filename === 'model_param.json') {
            try {
                const modelParamsHandler = require('./modelParamsHandler.js');
                modelParamsHandler.invalidateCache();
            } catch (e) {
                log.warn("Failed to invalidate cache", e);
            }
        }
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
        
        currentSessionHistoryPath = path.join(HISTORY_SESSION_PATH, `${today}_${timestampStr}_${sessionId}.json`);
    }
    
    if (!await fs.pathExists(currentSessionHistoryPath)) {
        const initialStructure = {
            title: "New Conversation",
            modelParam,
            systemInstruction,
            turns: []
        };
        await fs.writeJson(currentSessionHistoryPath, initialStructure, { spaces: 2 });
        activeSessionCache = initialStructure; // Lưu cấu trúc mới vào cache
    } else {
        // Nạp sẵn dữ liệu cũ từ tệp lên cache RAM
        activeSessionCache = await readJsonSafely(currentSessionHistoryPath);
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
    log.debug(`appendTurnToSession called for sessionId: ${sessionId}, turn: ${JSON.stringify(turn)}`);
    try {
        await fs.ensureDir(HISTORY_SESSION_PATH);
        let data;
        // TỐI ƯU HÓA: Sử dụng cache RAM nếu trùng khớp đường dẫn, loại bỏ việc đọc file trùng lặp
        if (activeSessionCache && currentSessionHistoryPath === filePath) {
            data = activeSessionCache;
        } else {
            data = await readJsonSafely(filePath, { title: "New Conversation", modelParam: {}, systemInstruction: "", turns: [] });
        }
        data.turns.push(turn);
        activeSessionCache = data; // Cập nhật cache RAM
        await fs.writeJson(filePath, data, { spaces: 2 });
    } catch (error) {
        log.alert('Error writing turn to session history:', error);
    }
}


async function readHistorySession(filenameOrId) {
    log.debug(`readHistorySession request for: ${filenameOrId}`);
    let filePath;
    if (filenameOrId.endsWith('.json')) {
        filePath = path.join(HISTORY_SESSION_PATH, filenameOrId);
    } else {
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
                    filePath = path.join(HISTORY_SESSION_PATH, `${today}_00-00-00_${filenameOrId}.json`);
                }
            } catch (e) {
                const today = formatDate();
                filePath = path.join(HISTORY_SESSION_PATH, `${today}_00-00-00_${filenameOrId}.json`);
            }
        }
    }
    const sessionData = await readJsonSafely(filePath);
    // Đồng bộ cache RAM nếu tệp được đọc trùng khớp với session đang hoạt động
    if (currentSessionHistoryPath === filePath) {
        activeSessionCache = sessionData;
    }
    return sessionData;
}

async function writeHistorySession(filename, data) {
    log.debug(`writeHistorySession writing to session file: ${filename}`);
    const filePath = path.join(HISTORY_SESSION_PATH, filename);
    if (currentSessionHistoryPath === filePath) {
        activeSessionCache = data; // Đồng bộ cache RAM khi có tác vụ ghi ngoài (rerun/delete/branch)
    }
    return writeJsonSafely(filePath, data);
}

async function getHistorySessions() {
    try {
        if (!await fs.pathExists(HISTORY_SESSION_PATH)) return [];
        const files = await fs.readdir(HISTORY_SESSION_PATH);
        const historyFiles = files.filter(file => {
            return (file.startsWith('history_') || /^\d{4}-\d{2}-\d{2}/.test(file)) && file.endsWith('.json') && file !== 'historyIndex.json';
        });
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
            .filter(file => (file.startsWith('history_') || /^\d{4}-\d{2}-\d{2}/.test(file)) && file.endsWith('.json') && file !== 'historyIndex.json')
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
    writeHistorySession, // Thêm export
    getHistorySessions,
    readFullHistory,
    readGlobalHistory,
    getHistoryIndex,
    saveHistoryIndex,
    deleteHistorySession,
    renameHistorySession,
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
    getConfigFiles,
    readConfigFile,
    writeConfigFile,
    currentSessionHistoryPath: () => currentSessionHistoryPath,
    setCurrentSessionHistoryPath: (p) => { currentSessionHistoryPath = p; }
};