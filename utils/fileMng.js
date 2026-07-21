/**
 * utils/fileMng.js
 * Quản lý tệp tin và cơ sở dữ liệu lịch sử phiên trò chuyện
 */

const fs = require('fs-extra');
const path = require('path');
const log = require('./logger.js');
const mediaUploader = require('./mediaUploader.js');
const crypto = require('crypto');

const DATA_PATH = path.join(__dirname, '../data');
const PROMPT_PATH = path.join(DATA_PATH, 'prompt'); 
const HISTORY_SESSION_PATH = path.join(DATA_PATH, 'history');
const HISTORY_MEDIA_PATH = path.join(HISTORY_SESSION_PATH, 'media');
const HISTORY_LITE_PATH = path.join(PROMPT_PATH, 'history_lite.json');
const INTEREST_PATH = path.join(PROMPT_PATH, 'interest.json');
const PERSONA_PATH = path.join(PROMPT_PATH, 'persona.json');
const MODEL_PARAMS_PATH = path.join(DATA_PATH, 'model_param.json');
const CONFIG_PATH = path.join(__dirname, '../config.json');

let currentSessionHistoryPath = null;
let activeSessionCache = null;

const sanitizeFileName = (name) => name.replace(/[^a-zA-Z0-9.-]/g, '_');

/**
 * Tạo mã SHA-256 bất đồng bộ bằng luồng streaming (Non-blocking File Stream Hashing)
 * Tuyệt đối không nạp tệp nhị phân lớn vào RAM để băm, ngăn chặn 100% lỗi cạn kiệt RAM (OOM)
 */
function getFileHashAsync(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', data => hash.update(data));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', err => reject(err));
    });
}

async function saveMediaAttachments(sessionId, attachments) {
    if (!attachments || attachments.length === 0) return [];

    const savedAttachments = [];
    for (let i = 0; i < attachments.length; i++) {
        const att = attachments[i];
        
        // Nếu đính kèm đã có hash và không có dữ liệu thô, giữ nguyên (re-loaded turn)
        if (att.hash && !att.data && !att.text) {
            savedAttachments.push(att);
            continue;
        }

        let hash = att.hash || null;
        let cloudUrl = att.cloudUrl || null;
        let finalData = att.data;
        let finalText = att.text;

        const isBinary = att.type === 'image' || att.type === 'video';

        // TỐI ƯU HÓA: Phân mảnh đọc dữ liệu streaming chống OOM cho các file có dung lượng lớn hơn 10MB
        if (att.path && await fs.pathExists(att.path)) {
            try {
                const stats = await fs.stat(att.path);
                const fileSizeMB = stats.size / (1024 * 1024);
                const MAX_RAM_BASE64_SIZE_MB = 10; // Ngưỡng an toàn

                if (isBinary && fileSizeMB > MAX_RAM_BASE64_SIZE_MB) {
                    log.info(`[File Manager] Large file detected (${fileSizeMB.toFixed(2)}MB). Using Streaming Hash and direct direct cloud upload to prevent Memory Bloat.`);
                    
                    // Tạo mã SHA-256 không chặn luồng Event Loop
                    hash = await getFileHashAsync(att.path);

                    // Tải thẳng luồng tệp tin lên cloud
                    try {
                        cloudUrl = await mediaUploader.uploadIfNeeded(att.path, att.name || 'file', att.mimeType);
                    } catch (uploadErr) {
                        log.warn(`[File Manager] Cloud upload failed for large streaming file: ${att.name || 'unnamed'}. Lỗi: ${uploadErr.message}`);
                    }

                    // Tệp lớn tuyệt đối KHÔNG chuyển đổi toString('base64') vào RAM
                    finalData = undefined;
                } else {
                    // Tệp nhỏ, nạp an toàn
                    const buffer = await fs.readFile(att.path);
                    hash = crypto.createHash('sha256').update(buffer).digest('hex');

                    if (isBinary) {
                        try {
                            cloudUrl = await mediaUploader.uploadIfNeeded(buffer, att.name || 'file', att.mimeType);
                        } catch (uploadErr) {
                            log.warn(`[File Manager] Không thể tải tệp tin lên Cloud: ${att.name || 'unnamed'}. Lỗi: ${uploadErr.message}`);
                        }

                        if (cloudUrl) {
                            finalData = undefined;
                        } else if (!finalData) {
                            finalData = buffer.toString('base64');
                        }
                    } else {
                        finalText = buffer.toString('utf-8');
                    }
                }
            } catch (readErr) {
                log.alert(`[File Manager] Lỗi xử lý tệp tin đính kèm từ path: ${att.path}`, readErr);
            }
        } else if (att.data || att.text) {
            const content = att.data || att.text || '';
            const buffer = isBinary ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
            hash = crypto.createHash('sha256').update(buffer).digest('hex');

            if (isBinary) {
                try {
                    cloudUrl = await mediaUploader.uploadIfNeeded(buffer, att.name || 'file', att.mimeType);
                } catch (uploadErr) {
                    log.warn(`[File Manager] Không thể tải tệp tin lên Cloud: ${att.name || 'unnamed'}. Lỗi: ${uploadErr.message}`);
                }

                if (cloudUrl) {
                    finalData = undefined;
                }
            } else {
                finalText = content;
            }
        }

        savedAttachments.push({
            type: att.type,
            name: att.name,
            mimeType: att.mimeType,
            hash: hash,
            data: finalData,
            text: finalText,
            cloudUrl: cloudUrl,
            path: att.path
        });
    }
    return savedAttachments;
}

async function loadMediaAttachments(attachments) {
    return attachments;
}

function stripAttachmentData(sessionData) {
    const copy = JSON.parse(JSON.stringify(sessionData));
    if (copy && copy.turns) {
        for (const turn of copy.turns) {
            if (turn.attachments) {
                for (const att of turn.attachments) {
                    if (att.hash && att.cloudUrl && (att.type === 'image' || att.type === 'video')) {
                        delete att.data;
                        delete att.text;
                    }
                }
            }
        }
    }
    return copy;
}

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
    
    let indexData = { folders: {}, root: [], titles: {}, projectKnowledge: {} };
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
    if (!indexData.projectKnowledge) indexData.projectKnowledge = {};
    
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
            
            if (currentSessionHistoryPath && path.basename(currentSessionHistoryPath) === filename) {
                currentSessionHistoryPath = null;
                activeSessionCache = null;
            }
            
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
    await fs.ensureDir(HISTORY_MEDIA_PATH);
    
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
        activeSessionCache = initialStructure;
    } else {
        activeSessionCache = await readJsonSafely(currentSessionHistoryPath);
        if (activeSessionCache && activeSessionCache.turns) {
            for (const turn of activeSessionCache.turns) {
                if (turn.attachments) {
                    await loadMediaAttachments(turn.attachments);
                }
            }
        }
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
    
    log.debug(`appendTurnToSession called for sessionId: ${sessionId}`, turn);
    
    try {
        await fs.ensureDir(HISTORY_SESSION_PATH);
        let data;
        if (activeSessionCache && currentSessionHistoryPath === filePath) {
            data = activeSessionCache;
        } else {
            data = await readJsonSafely(filePath, { title: "New Conversation", modelParam: {}, systemInstruction: "", turns: [] });
            if (data.turns) {
                for (const t of data.turns) {
                    if (t.attachments) {
                        await loadMediaAttachments(t.attachments);
                    }
                }
            }
        }
        
        turn.attachments = await saveMediaAttachments(sessionId, turn.attachments);
        
        const cleanTurn = stripAttachmentData({ turns: [turn] }).turns[0];
        
        data.turns.push(cleanTurn);
        activeSessionCache = data;
        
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
                const matchedFile = files.find(f => f.includes(filenameOrId));
                if (matchedFile) {
                    filePath = path.join(HISTORY_SESSION_PATH, matchedFile);
                } else {
                    filePath = path.join(HISTORY_SESSION_PATH, filenameOrId);
                }
            } catch (e) {
                filePath = path.join(HISTORY_SESSION_PATH, filenameOrId);
            }
        }
    }
    const sessionData = await readJsonSafely(filePath);
    if (sessionData && sessionData.turns) {
        for (const turn of sessionData.turns) {
            if (turn.attachments) {
                await loadMediaAttachments(turn.attachments);
            }
        }
    }
    if (currentSessionHistoryPath === filePath) {
        activeSessionCache = sessionData;
    }
    return sessionData;
}

async function writeHistorySession(filename, data) {
    log.debug(`writeHistorySession writing to session file: ${filename}`);
    const filePath = path.join(HISTORY_SESSION_PATH, filename);
    if (data && data.turns) {
        const parts = filename.replace('.json', '').split('_');
        const sessionId = parts[parts.length - 1] || 'loadedSession';
        for (const turn of data.turns) {
            if (turn.attachments) {
                turn.attachments = await saveMediaAttachments(sessionId, turn.attachments);
            }
        }
    }
    if (currentSessionHistoryPath === filePath) {
        activeSessionCache = data;
    }
    const dataToSave = stripAttachmentData(data);
    return writeJsonSafely(filePath, dataToSave);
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
                for (const turn of data.turns) {
                    if (turn.attachments) {
                        await loadMediaAttachments(turn.attachments);
                    }
                }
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
                for (const turn of data.turns) {
                    if (turn.attachments) {
                        await loadMediaAttachments(turn.attachments);
                    }
                }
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
    writeHistorySession,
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
