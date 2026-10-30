const activeSessionRef = require('./storage/activeSessionRef.js');
const jsonSafe = require('./storage/jsonSafe.js');
const mediaStore = require('./storage/mediaStore.js');
const sessionStore = require('./storage/sessionStore.js');
const historyIndexStore = require('./storage/historyIndexStore.js');
const memoryStore = require('./storage/memoryStore.js');
const configStore = require('./storage/configStore.js');

module.exports = {
    // Session operations
    initSessionHistory: sessionStore.initSessionHistory,
    appendTurnToSession: sessionStore.appendTurnToSession,
    readHistorySession: sessionStore.readHistorySession,
    writeHistorySession: sessionStore.writeHistorySession,
    getHistorySessions: sessionStore.getHistorySessions,
    readFullHistory: sessionStore.readFullHistory,
    readGlobalHistory: sessionStore.readGlobalHistory,
    
    // Index operations
    getHistoryIndex: historyIndexStore.getHistoryIndex,
    saveHistoryIndex: historyIndexStore.saveHistoryIndex,
    deleteHistorySession: historyIndexStore.deleteHistorySession,
    renameHistorySession: historyIndexStore.renameHistorySession,
    
    // Memory & prompt stores
    writeHistoryLite: memoryStore.writeHistoryLite,
    readHistoryLite: memoryStore.readHistoryLite,
    writeInterestData: memoryStore.writeInterestData,
    readInterestData: memoryStore.readInterestData,
    readPersona: memoryStore.readPersona,
    readNotebook: memoryStore.readNotebook,
    readExample: memoryStore.readExample,
    
    // Config operations
    readConfig: configStore.readConfig,
    getConfigFiles: configStore.getConfigFiles,
    readConfigFile: configStore.readConfigFile,
    writeConfigFile: configStore.writeConfigFile,
    readFile: configStore.readFile,
    formatDate: jsonSafe.formatDate,
    
    // Media & utils
    getFileHashAsync: mediaStore.getFileHashAsync,
    saveMediaAttachments: mediaStore.saveMediaAttachments,
    loadMediaAttachments: mediaStore.loadMediaAttachments,
    stripAttachmentData: mediaStore.stripAttachmentData,
    readJsonSafely: jsonSafe.readJsonSafely,
    writeJsonSafely: jsonSafe.writeJsonSafely,

    // Active session path global reference accessors
    currentSessionHistoryPath: activeSessionRef.getCurrentSessionHistoryPath,
    setCurrentSessionHistoryPath: activeSessionRef.setCurrentSessionHistoryPath
};