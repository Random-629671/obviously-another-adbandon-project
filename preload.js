const { contextBridge, ipcRenderer } = require('electron');
const { marked } = require('marked');
const hljs = require('highlight.js');

const customRenderer = {
    code(token) {
        const code = token.text || "";
        const lang = (token.lang || '').match(/\S*/)[0];
        let highlighted;
        
        if (lang && hljs.getLanguage(lang)) {
            try {
                highlighted = hljs.highlight(code, { language: lang }).value;
            } catch (__) {
                highlighted = code;
            }
        } else {
            highlighted = code
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;");
        }
        
        return `<pre class="hljs markdown-code-block"><code class="language-${lang}">${highlighted}</code></pre>`;
    },
    html(token) {
        return token.text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }
};

marked.use({ renderer: customRenderer });

marked.setOptions({
    gfm: true,
    breaks: true
});

contextBridge.exposeInMainWorld('electronAPI', {
    sendMessage: (message) => ipcRenderer.send('send-message', message),

    getHistory: () => ipcRenderer.invoke('get-history'),
    getLogContent: () => ipcRenderer.invoke('get-log-content'),

    getConfigFiles: () => ipcRenderer.invoke('get-config-files'),
    getConfigFile: (filename) => ipcRenderer.invoke('get-config-file', filename),
    saveConfigFile: (payload) => ipcRenderer.invoke('save-config-file', payload),
    
    getConfig: () => ipcRenderer.invoke('get-config'),
    
    getProjectConstants: () => ipcRenderer.invoke('get-project-constants'),
    getProjectStrings: () => ipcRenderer.invoke('get-project-strings'),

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

    /* FIX MARKDOWN: Ép async: false để trả về string đồng bộ, tránh lỗi [object Promise] */
    markdownToHTML: (text) => {
        if (!text) return "";
        try {
            return marked.parse(text, { async: false });
        } catch (e) {
            return text;
        }
    },

    on: (channel, func) => {
        let validChannels = ['play-bot-speech'];
        if (validChannels.includes(channel)) {
            ipcRenderer.on(channel, (event, ...args) => func(...args));
        }
    },
});