const fs = require('fs-extra');
const path = require('path');
const log = require('../logger.js');
const { formatDate, readJsonSafely, writeJsonSafely } = require('./jsonSafe.js');
const { saveMediaAttachments, loadMediaAttachments, stripAttachmentData } = require('./mediaStore.js');
const activeSessionRef = require('./activeSessionRef.js');

const DATA_PATH = path.join(__dirname, '../../../data');
const HISTORY_SESSION_PATH = path.join(DATA_PATH, 'historys');
const HISTORY_MEDIA_PATH = path.join(HISTORY_SESSION_PATH, 'media');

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

async function initSessionHistory(sessionId, modelParam = {}, systemInstruction = "", filename = null) {
    await fs.ensureDir(HISTORY_SESSION_PATH);
    await fs.ensureDir(HISTORY_MEDIA_PATH);
    
    let currentPath;
    if (filename) {
        currentPath = path.join(HISTORY_SESSION_PATH, filename);
    } else {
        const today = formatDate();
        const now = new Date();
        const hours = now.getHours().toString().padStart(2, '0');
        const minutes = now.getMinutes().toString().padStart(2, '0');
        const seconds = now.getSeconds().toString().padStart(2, '0');
        const timestampStr = `${hours}-${minutes}-${seconds}`;
        
        currentPath = path.join(HISTORY_SESSION_PATH, `${today}_${timestampStr}_${sessionId}.json`);
    }
    
    activeSessionRef.setCurrentSessionHistoryPath(currentPath);
    
    if (!await fs.pathExists(currentPath)) {
        const initialStructure = {
            title: "New Conversation",
            modelParam,
            systemInstruction: systemInstruction || "",
            turns: []
        };
        await writeJsonSafely(currentPath, initialStructure);
        activeSessionRef.setActiveSessionCache(initialStructure);
    } else {
        const activeCache = await readJsonSafely(currentPath);
        if (activeCache && activeCache.turns) {
            for (const turn of activeCache.turns) {
                if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                    await loadMediaAttachments(turn.attachments);
                } else if (!Array.isArray(turn.attachments)) {
                    turn.attachments = [];
                }
            }
        }
        activeSessionRef.setActiveSessionCache(activeCache);
    }
    log.info(`Active session path registered to: ${currentPath}`);
}

async function appendTurnToSession(sessionId, turn) {
    let filePath = activeSessionRef.getCurrentSessionHistoryPath();
    if (!filePath) {
        const today = formatDate();
        const now = new Date();
        const hours = now.getHours().toString().padStart(2, '0');
        const minutes = now.getMinutes().toString().padStart(2, '0');
        const seconds = now.getSeconds().toString().padStart(2, '0');
        const timestampStr = `${hours}-${minutes}-${seconds}`;
        filePath = path.join(HISTORY_SESSION_PATH, `${today}_${timestampStr}_${sessionId}.json`);
        activeSessionRef.setCurrentSessionHistoryPath(filePath);
    }
    
    log.debug(`appendTurnToSession called for sessionId: ${sessionId}`, turn);
    
    try {
        await fs.ensureDir(HISTORY_SESSION_PATH);
        let data;
        const activeCache = activeSessionRef.getActiveSessionCache();
        if (activeCache && activeSessionRef.getCurrentSessionHistoryPath() === filePath) {
            data = activeCache;
        } else {
            data = await readJsonSafely(filePath, { title: "New Conversation", modelParam: {}, systemInstruction: "", turns: [] });
            if (data.turns) {
                for (const t of data.turns) {
                    if (Array.isArray(t.attachments) && t.attachments.length > 0) {
                        await loadMediaAttachments(t.attachments);
                    } else if (!Array.isArray(t.attachments)) {
                        t.attachments = [];
                    }
                }
            }
        }
        
        if (!Array.isArray(turn.attachments)) {
            turn.attachments = [];
        }
        turn.attachments = await saveMediaAttachments(sessionId, turn.attachments);
        
        const cleanTurn = stripAttachmentData({ turns: [turn] }).turns[0];
        if (!Array.isArray(cleanTurn.attachments)) {
            cleanTurn.attachments = [];
        }
        
        data.turns.push(cleanTurn);
        activeSessionRef.setActiveSessionCache(data);
        
        await writeJsonSafely(filePath, data);
    } catch (error) {
        log.alert('Error writing turn to session history:', error);
    }
}

async function readHistorySession(filenameOrId) {
    log.debug(`readHistorySession request for: ${filenameOrId}`);
    let filePath;
    const currentPath = activeSessionRef.getCurrentSessionHistoryPath();
    if (filenameOrId.endsWith('.json')) {
        filePath = path.join(HISTORY_SESSION_PATH, filenameOrId);
    } else {
        if (currentPath && filenameOrId === path.basename(currentPath, '.json').split('_').pop()) {
            filePath = currentPath;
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
                log.warn(`[sessionStore] Could not search directory for ${filenameOrId}, using fallback path:`, e.message);
                filePath = path.join(HISTORY_SESSION_PATH, filenameOrId);
            }
        }
    }
    const sessionData = await readJsonSafely(filePath);
    if (sessionData && sessionData.turns) {
        for (const turn of sessionData.turns) {
            if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                await loadMediaAttachments(turn.attachments);
            } else if (!Array.isArray(turn.attachments)) {
                turn.attachments = [];
            }
        }
    }
    if (currentPath === filePath) {
        activeSessionRef.setActiveSessionCache(sessionData);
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
            if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                turn.attachments = await saveMediaAttachments(sessionId, turn.attachments);
            } else if (!Array.isArray(turn.attachments)) {
                turn.attachments = [];
            }
        }
    }
    if (activeSessionRef.getCurrentSessionHistoryPath() === filePath) {
        activeSessionRef.setActiveSessionCache(data);
    }
    const dataToSave = stripAttachmentData(data);
    return writeJsonSafely(filePath, dataToSave);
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
                    if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                        await loadMediaAttachments(turn.attachments);
                    } else if (!Array.isArray(turn.attachments)) {
                        turn.attachments = [];
                    }
                }
                const turnsWithTimestamp = data.turns.map(turn => ({
                    role: turn.role,
                    text: turn.text,
                    timestamp: turn.timestamp || turn.createTime,
                    isThought: turn.isThought,
                    attachments: Array.isArray(turn.attachments) ? turn.attachments : []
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
                    if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                        await loadMediaAttachments(turn.attachments);
                    } else if (!Array.isArray(turn.attachments)) {
                        turn.attachments = [];
                    }
                }
                const base = path.basename(file, '.json');
                const parts = base.split('_');
                const sessionId = parts[parts.length - 1] || 'unknown';
                
                const formattedTurns = data.turns.map(turn => ({
                    role: turn.role === 'model' ? 'model' : 'user',
                    text: turn.text,
                    timestamp: turn.timestamp || turn.createTime,
                    sessionId: sessionId,
                    isThought: turn.isThought,
                    attachments: Array.isArray(turn.attachments) ? turn.attachments : []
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
    HISTORY_SESSION_PATH,
    getHistorySessions,
    initSessionHistory,
    appendTurnToSession,
    readHistorySession,
    writeHistorySession,
    readFullHistory,
    readGlobalHistory
};