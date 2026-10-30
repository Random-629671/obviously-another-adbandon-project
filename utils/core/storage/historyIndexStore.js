const fs = require('fs-extra');
const path = require('path');
const log = require('../logger.js');
const { writeJsonSafely } = require('./jsonSafe.js');
const { HISTORY_SESSION_PATH, getHistorySessions } = require('./sessionStore.js');
const activeSessionRef = require('./activeSessionRef.js');

const INDEX_PATH = path.join(HISTORY_SESSION_PATH, 'historyIndex.json');

async function getHistoryIndex() {
    log.debug("getHistoryIndex initiated");
    await fs.ensureDir(HISTORY_SESSION_PATH);
    
    let indexData = { folders: {}, root: [], titles: {}, projectKnowledge: {} };
    if (await fs.pathExists(INDEX_PATH)) {
        try {
            indexData = await fs.readJson(INDEX_PATH);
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
    
    await writeJsonSafely(INDEX_PATH, indexData);
    return indexData;
}

async function saveHistoryIndex(data) {
    log.debug("saveHistoryIndex written");
    return writeJsonSafely(INDEX_PATH, data);
}

async function deleteHistorySession(filename) {
    log.debug(`deleteHistorySession physical deletion of: ${filename}`);
    const filePath = path.join(HISTORY_SESSION_PATH, filename);
    try {
        if (await fs.pathExists(filePath)) {
            await fs.remove(filePath);
            
            const currentPath = activeSessionRef.getCurrentSessionHistoryPath();
            if (currentPath && path.basename(currentPath) === filename) {
                activeSessionRef.clearActiveSession();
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
            await writeJsonSafely(filePath, sessionData);
            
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

module.exports = {
    INDEX_PATH,
    getHistoryIndex,
    saveHistoryIndex,
    deleteHistorySession,
    renameHistorySession
};