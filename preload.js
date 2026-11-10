const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { marked } = require('marked');
const hljs = require('highlight.js');
const contracts = require('./utils/core/contracts');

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
    },
    link(token) {
        const href = token.href || "";
        const title = token.title ? ` title="${token.title.replace(/"/g, '&quot;')}"` : "";
        const text = token.text || "";
        const cleanHref = href.trim();

        // Chống Stored XSS: Chỉ cho phép các giao thức an toàn, vô hiệu hóa hoàn toàn javascript:, vbscript:, data:
        const isSafe = /^(https?:|mailto:|#|\/|\.\/)/i.test(cleanHref);
        if (!isSafe && cleanHref.includes(':')) {
            return `<span>${text}</span>`;
        }

        const safeHref = cleanHref.replace(/"/g, '&quot;');
        return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer"${title}>${text}</a>`;
    }
};

marked.use({ renderer: customRenderer });

marked.setOptions({
    gfm: true,
    breaks: true
});

contextBridge.exposeInMainWorld('electronAPI', {
    sendMessage: (message) => ipcRenderer.send('send-message', message),
    abortRequest: () => ipcRenderer.invoke('chat:abort-request'),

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

    createCodingSession: (meta) => ipcRenderer.invoke('create-coding-session', meta),
    updateCodingMetadata: (payload) => ipcRenderer.invoke('update-coding-metadata', payload),
    updateWorkspaceSettings: (payload) => ipcRenderer.invoke('coding:update-workspace-settings', payload),
    selectDirectory: () => ipcRenderer.invoke('select-directory'),

    getMcpStatus: () => ipcRenderer.invoke('system:get-mcp-status'),
    showConfirmDialog: (options) => ipcRenderer.invoke('show-confirm-dialog', options),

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

    getAvailablePersonas: () => ipcRenderer.invoke('get-available-personas'),

    getPathForFile: (file) => {
        if (!file) return null;
        try {
            if (webUtils && typeof webUtils.getPathForFile === 'function') {
                return webUtils.getPathForFile(file);
            }
        } catch (e) {}
        return file.path || null;
    },

    markdownToHTML: (text) => {
        if (!text) return "";
        try {
            return marked.parse(text, { async: false });
        } catch (e) {
            return text;
        }
    },

    contracts: {
        createEnvelope: (params) => contracts.createEnvelope(params),
        validateEnvelope: (envelope) => contracts.validateEnvelope(envelope),
        createSendMessageRequest: (params) => contracts.createSendMessageRequest(params),
        validateSendMessageRequest: (req) => contracts.validateSendMessageRequest(req),
        createSessionActionRequest: (params) => contracts.createSessionActionRequest(params),
        validateSessionActionRequest: (req) => contracts.validateSessionActionRequest(req),
        createCodingMetaUpdateRequest: (params) => contracts.createCodingMetaUpdateRequest(params),
        validateCodingMetaUpdateRequest: (req) => contracts.validateCodingMetaUpdateRequest(req),
        createAttachment: (params) => contracts.createAttachment(params),
        validateAttachment: (att) => contracts.validateAttachment(att),
        createTurn: (params) => contracts.createTurn(params),
        validateTurn: (turn) => contracts.validateTurn(turn),
        VALID_ENVELOPE_TYPES: contracts.VALID_ENVELOPE_TYPES,
        VALID_EMOTION_TONES: contracts.VALID_EMOTION_TONES,
        VALID_MESSAGE_SOURCES: contracts.VALID_MESSAGE_SOURCES,
        VALID_SESSION_ACTIONS: contracts.VALID_SESSION_ACTIONS
    },

    on: (channel, func) => {
        let validChannels = ['play-bot-speech'];
        if (validChannels.includes(channel)) {
            ipcRenderer.on(channel, (event, ...args) => func(...args));
        }
    },
});