const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    sendMessage: (message) => ipcRenderer.send('send-message', message),

    getHistory: () => ipcRenderer.invoke('get-history'),
    getLogContent: () => ipcRenderer.invoke('get-log-content'),

    getConfigFiles: () => ipcRenderer.invoke('get-config-files'),
    getConfigFile: (filename) => ipcRenderer.invoke('get-config-file', filename),
    saveConfigFile: (payload) => ipcRenderer.invoke('save-config-file', payload),
    
    getConfig: () => ipcRenderer.invoke('get-config'),

    getHistorySessions: () => ipcRenderer.invoke('get-history-sessions'),
    loadHistorySession: (filename) => ipcRenderer.invoke('load-history-session', filename),
    newChatSession: () => ipcRenderer.invoke('new-chat-session'),
    
    renameHistorySession: (filename, newName) => ipcRenderer.invoke('rename-history-session', { filename, newName }),
    deleteHistorySession: (filename) => ipcRenderer.invoke('delete-history-session', filename),
    getHistoryIndex: () => ipcRenderer.invoke('get-history-index'),
    saveHistoryIndex: (index) => ipcRenderer.invoke('save-history-index', index),

    onBotResponse: (callback) => ipcRenderer.on('bot-response', (_event, value) => callback(value)),
    onLogUpdate: (callback) => ipcRenderer.on('log-update', (_event, value) => callback(value)),
    onAddChatMessage: (callback) => ipcRenderer.on('add-chat-message', (_event, value) => callback(value)),
    onSessionRenamed: (callback) => ipcRenderer.on('session-renamed', (_event, value) => callback(value)),

    synthesizeSpeech: (text) => ipcRenderer.invoke('synthesize-speech', text),
    transcribeAudio: (audioBuffer) => ipcRenderer.invoke('transcribe-audio', audioBuffer),

    deleteTurn: (payload) => ipcRenderer.invoke('delete-turn', payload),
    branchSession: (payload) => ipcRenderer.invoke('branch-session', payload),
    rerunTurn: (payload) => ipcRenderer.invoke('rerun-turn', payload),
    editTurn: (payload) => ipcRenderer.invoke('edit-turn', payload),
    
    getActiveSessionTokenCount: () => ipcRenderer.invoke('get-active-session-token-count'),
    activeSummarize: () => ipcRenderer.invoke('active-summarize'),

    on: (channel, func) => {
        let validChannels = ['play-bot-speech'];
        if (validChannels.includes(channel)) {
            ipcRenderer.on(channel, (event, ...args) => func(...args));
        }
    },
});