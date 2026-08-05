const { ipcMain, dialog } = require('electron');
const chatbotService = require('../serviceHandler.js');
const fileManager = require('../../../utils/core/fileMng');
const log = require('../../../utils/core/logger');
const speechClient = require('../../speech/speechClient');
const path = require('path');
const fs = require('fs-extra');
const { TEMP_PATH } = require('../../../utils/config/pythonConfig');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler');
const projectStringHandler = require('../../../utils/config/projectStringHandler');
const mcpHandler = require('../mcpHandler.js');
const historyManager = require('../../session/historyManager.js');

let isUserSent = false, timeout = null, proactiveTries = 0;

function getLiveConfig() {
    const constants = projectConstantsHandler.getConstantsSync();
    try {
        const stateManager = require('../../session/stateManager.js');
        const state = stateManager.getState();
        if (state && state.config) {
            return state.config;
        }
    } catch (e) {
        log.warn("Failed to retrieve live config from stateManager, falling back.", e);
    }
    return {
        waitingTime: 90,
        inactiveWaitTimeMinute: 1,
        provider: constants.defaults?.provider || "gemini",
        proactive: { enabled: false }
    };
}

function registerIpcHandlers(mainWindow) {
    proactiveMessageSingal();

    ipcMain.handle('select-directory', async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
            properties: ['openDirectory']
        });
        if (!result.canceled && result.filePaths.length > 0) {
            return result.filePaths[0];
        }
        return null;
    });

    ipcMain.handle('create-coding-session', async (event, meta) => {
        log.debug("IPC invoke 'create-coding-session'");
        return historyManager.createCodingSession(meta);
    });

    ipcMain.handle('update-coding-metadata', async (event, payload) => {
        log.debug("IPC invoke 'update-coding-metadata'");
        return historyManager.updateCodingMetadata(payload);
    });

    ipcMain.on('send-message', async (event, userMessage) => {
        log.debug("IPC 'send-message' payload:", userMessage);
        
        if (!mainWindow || mainWindow.isDestroyed()) {
            log.warn("Main window is not available or has been destroyed. Message skipped.");
            return;
        }

        if (!userMessage || (typeof userMessage === 'string' && !userMessage.trim())) {
            mainWindow.webContents.send('bot-response', {
                type: 'error',
                content: projectStringHandler.getString('errCatchFailed') || "Văn bản không hợp lệ.",
                meta: {}
            });
            return;
        }

        try {
            const logMsg = typeof userMessage === 'string' ? userMessage : userMessage.message;
            log.info(`User: ${logMsg}`);
            mainWindow.webContents.send('bot-response', {
                type: 'text',
                content: '...',
                isChunk: true,
                meta: {}
            });

            await chatbotService.sendMessage(userMessage);

            clearTimeout(timeout);
            proactiveTries = 0;
            proactiveMessageSingal();
            isUserSent = true;
        } catch (err) {
            log.alert("Error handling send-message IPC:", err);
            mainWindow.webContents.send('bot-response', {
                type: 'error',
                content: err.message || "Lỗi xử lý hệ thống backend.",
                meta: {}
            });
        }
    });

    ipcMain.handle('get-history', () => {
        log.debug("IPC invoke 'get-history'");
        return fileManager.readGlobalHistory();
    });

    ipcMain.handle('get-project-constants', () => {
        log.debug("IPC invoke 'get-project-constants'");
        return projectConstantsHandler.getConstantsSync();
    });

    ipcMain.handle('get-project-strings', () => {
        log.debug("IPC invoke 'get-project-strings'");
        return projectStringHandler.getStringsSync();
    });

    ipcMain.handle('get-config-files', () => {
        log.debug("IPC invoke 'get-config-files'");
        return fileManager.getConfigFiles();
    });

    // Cải tiến: Hỗ trợ đọc thông minh các file cấu hình nâng cấp (notebook, constants...) qua tệp/đường dẫn tương đối
    ipcMain.handle('get-config-file', async (event, filename) => {
        log.debug(`IPC invoke 'get-config-file' for: ${filename}`);
        const basename = path.basename(filename);

        if (basename === 'projectConstants.json') {
            const targetPath = path.resolve(__dirname, '../../../data/projectConstants.json');
            return fs.readJson(targetPath);
        } else if (basename === 'notebook.json') {
            const targetPath = path.resolve(__dirname, '../../../data/prompt/notebook.json');
            return fs.readJson(targetPath);
        } else if (filename.startsWith('data/prompt/') || filename.startsWith('data/unused/')) {
            // Đọc trực tiếp các tệp persona theo đường dẫn tương đối an toàn
            const resolvedPath = path.resolve(__dirname, '../../../', filename);
            if (await fs.pathExists(resolvedPath)) {
                return fs.readJson(resolvedPath);
            }
        }
        return fileManager.readConfigFile(filename);
    });

    ipcMain.handle('save-config-file', async (event, { filename, data }) => {
        log.debug(`IPC invoke 'save-config-file' for: ${filename}`);
        let result = { success: false };
        const basename = path.basename(filename);
        const stateManager = require('../../session/stateManager.js');

        // Phân tuyến ghi dữ liệu tuỳ chỉnh
        if (basename === 'projectConstants.json') {
            const targetPath = path.resolve(__dirname, '../../../data/projectConstants.json');
            try {
                await fs.writeJson(targetPath, data, { spaces: 4 });
                await stateManager.reloadState('constants');
                result = { success: true };
            } catch (err) {
                log.alert("Failed to write custom projectConstants", err);
            }
        } else if (basename === 'notebook.json') {
            const targetPath = path.resolve(__dirname, '../../../data/prompt/notebook.json');
            try {
                await fs.writeJson(targetPath, data, { spaces: 4 });
                await stateManager.reloadState('notebook');
                result = { success: true };
            } catch (err) {
                log.alert("Failed to write custom notebook", err);
            }
        } else if (filename.startsWith('data/prompt/') || filename.startsWith('data/unused/')) {
            const resolvedPath = path.resolve(__dirname, '../../../', filename);
            try {
                await fs.ensureDir(path.dirname(resolvedPath));
                await fs.writeJson(resolvedPath, data, { spaces: 4 });
                await stateManager.reloadState('persona');
                result = { success: true };
            } catch (err) {
                log.alert(`Failed to write custom persona file at ${resolvedPath}`, err);
            }
        } else {
            result = await fileManager.writeConfigFile(filename, data);
        }
        
        // Reload và re-init các cấu hình lõi nếu lưu config.json
        if (basename === 'config.json') {
            try {
                await stateManager.reloadState('config');
                const state = stateManager.getState();
                
                // Đồng bộ cập nhật lại cả Persona nếu thay đổi liên kết file Persona active
                await stateManager.reloadState('persona');

                const api = chatbotService.getApi();
                if (api && typeof api.init === 'function') {
                    const activeTools = mcpHandler.getTools();
                    await api.init(state.config, state, activeTools);
                    log.info(`[IPC Dispatcher] Re-initialized API provider and active persona.`);
                }
            } catch (e) {
                log.warn("[IPC Dispatcher] Error re-initializing API tools on config save:", e);
            }
        }
        
        return result;
    });

    // Cải tiến: Thiết lập quét tệp bất đồng bộ để liệt kê các Persona khả dụng trong hệ thống
    ipcMain.handle('get-available-personas', async () => {
        log.debug("IPC invoke 'get-available-personas'");
        const promptDir = path.resolve(__dirname, '../../../data/prompt');
        const personasDir = path.join(promptDir, 'personas');
        const unusedDir = path.resolve(__dirname, '../../../data/unused');
        
        const files = [];

        // 1. Quét tệp tại data/prompt/personas/
        if (await fs.pathExists(personasDir)) {
            const list = await fs.readdir(personasDir);
            list.forEach(f => {
                if (f.endsWith('.json')) {
                    files.push({ name: `personas/${f}`, path: `data/prompt/personas/${f}` });
                }
            });
        }
        // 2. Quét các tệp persona ở data/prompt/ (Hỗ trợ tương thích ngược)
        if (await fs.pathExists(promptDir)) {
            const list = await fs.readdir(promptDir);
            list.forEach(f => {
                if (f.startsWith('persona') && f.endsWith('.json')) {
                    files.push({ name: f, path: `data/prompt/${f}` });
                }
            });
        }
        // 3. Quét tệp tại data/unused/
        if (await fs.pathExists(unusedDir)) {
            const list = await fs.readdir(unusedDir);
            list.forEach(f => {
                if (f.endsWith('.json')) {
                    files.push({ name: `unused/${f}`, path: `data/unused/${f}` });
                }
            });
        }

        return files;
    });
    
    ipcMain.handle('get-history-sessions', () => {
        log.debug("IPC invoke 'get-history-sessions'");
        return fileManager.getHistorySessions();
    });
    
    ipcMain.handle('load-history-session', async (event, filename) => {
        log.debug(`IPC invoke 'load-history-session' for: ${filename}`);
        const sessionData = await fileManager.readHistorySession(filename);
        if (sessionData) {
            const parts = filename.replace('.json', '').split('_');
            const sessionId = parts[parts.length - 1] || 'loadedSession';
            chatbotService.setActiveSession(sessionId, sessionData, filename);
            resetProactiveState();
        }
        return sessionData;
    });

    ipcMain.handle('new-chat-session', async () => {
        log.debug("IPC invoke 'new-chat-session' initiated physically");
        const res = await chatbotService.createNewSession();
        resetProactiveState();
        return { success: true, filename: res.filename };
    });

    ipcMain.handle('get-history-index', () => {
        log.debug("IPC invoke 'get-history-index'");
        return fileManager.getHistoryIndex();
    });

    ipcMain.handle('save-history-index', (event, index) => {
        log.debug("IPC invoke 'save-history-index'");
        return fileManager.saveHistoryIndex(index);
    });

    ipcMain.handle('rename-history-session', (event, { filename, newName }) => {
        log.debug(`IPC invoke 'rename-history-session' for: ${filename} to ${newName}`);
        return fileManager.renameHistorySession(filename, newName);
    });

    ipcMain.handle('delete-history-session', (event, filename) => {
        log.debug(`IPC invoke 'delete-history-session' for: ${filename}`);
        return fileManager.deleteHistorySession(filename);
    });

    ipcMain.handle('get-config', () => {
        log.debug("IPC invoke 'get-config'");
        return fileManager.readConfig();
    });

    ipcMain.handle('get-log-content', async () => {
        log.debug("IPC invoke 'get-log-content'");
        const logFilePath = log.getLogFilePath();
        try {
            return await fileManager.readFile(logFilePath, 'utf8');
        } catch (err) {
            log.alert("Could not load log file.", err);
            return "Could not load log file.";
        }
    });

    ipcMain.handle('synthesize-speech', async (event, segment) => {
        log.debug(`IPC invoke 'synthesize-speech': ${JSON.stringify(segment)}`);
        const liveConfig = await fileManager.readConfig();
        if (liveConfig?.tts?.enabled === false) {
            log.info("TTS skipped - currently disabled in configuration.");
            return null;
        }

        if (!segment || !segment.message || segment.message.trim() == '') {
            log.warn('Text is empty or undefined.');
            return null;
        }

        let audioPath = null;
        try {
            audioPath = await speechClient.synthesizeSpeech(segment);
            if (!audioPath) return null;

            const audioBuffer = await fs.readFile(audioPath);
            const base64Audio = `data:audio/wav;base64,${audioBuffer.toString('base64')}`;
            return base64Audio;
        } catch (error) {
            log.alert('Error synthesizing speech:', error);
            return null;
        } finally {
            if (audioPath) {
                try {
                    await fs.remove(audioPath);
                } catch (cleanupErr) {
                    log.warn(`Failed to clean up temporary audio file: ${audioPath}`, cleanupErr.message);
                }
            }
        }
    });

    ipcMain.handle('transcribe-audio', async (event, audioBuffer) => {
        log.debug("IPC invoke 'transcribe-audio'");
        const liveConfig = await fileManager.readConfig();
        if (liveConfig?.stt?.enabled === false) {
            log.warn("STT skipped - currently disabled in configuration.");
            return 'STT is currently disabled.';
        }

        await fs.ensureDir(TEMP_PATH);
        const tempFilePath = path.join(TEMP_PATH, `temp_rec_${Date.now()}.webm`);
        try {
            const buffer = Buffer.from(audioBuffer);
            await fs.writeFile(tempFilePath, buffer);
            log.info('IPC Handler', `Audio buffer saved to temporary file: ${tempFilePath}`);
            
            const transcription = await speechClient.transcribeAudio(tempFilePath);
            log.info('IPC Handler', `Transcription received: ${transcription}`);
            return transcription;

        } catch (error) {
            log.alert('Error transcribing audio:', error);
            return 'Error transcribing audio.';
        } finally {
            if (await fs.pathExists(tempFilePath)) {
                await fs.remove(tempFilePath);
                log.info('IPC Handler', `Cleaned up temporary audio file: ${tempFilePath}`);
            }
        }
    });

    ipcMain.handle('delete-turn', async (event, { filename, index }) => {
        log.debug(`IPC handle 'delete-turn' for ${filename} at index ${index}`);
        return chatbotService.deleteTurn(filename, index);
    });

    ipcMain.handle('branch-session', async (event, { filename, index }) => {
        log.debug(`IPC handle 'branch-session' for ${filename} at index ${index}`);
        return chatbotService.branchSession(filename, index);
    });

    ipcMain.handle('rerun-turn', async (event, { filename, index }) => {
        log.debug(`IPC handle 'rerun-turn' for ${filename} at index ${index}`);
        return chatbotService.rerunTurn(filename, index);
    });

    ipcMain.handle('edit-turn', async (event, { filename, index, newText }) => {
        log.debug(`IPC handle 'edit-turn' for ${filename} at index ${index}`);
        return chatbotService.editTurn(filename, index, newText);
    });

    ipcMain.handle('get-active-session-token-count', () => {
        log.debug("IPC invoke 'get-active-session-token-count'");
        return chatbotService.getActiveSessionTokenCount();
    });

    ipcMain.handle('active-summarize', async () => {
        log.info("Active summarize triggered manually.");
        try {
            await chatbotService.summarizeAndAnalyze();
            return { success: true };
        } catch (error) {
            log.alert("Failed to execute active summarize", error);
            return { success: false, error: error.message };
        }
    });
}

function resetProactiveState() {
    clearTimeout(timeout);
    timeout = null;
    isUserSent = false;
    proactiveTries = 0;
    proactiveMessageSingal();
}

function proactiveMessageSingal() {
    const liveConfig = getLiveConfig();
    const constants = projectConstantsHandler.getConstantsSync();
    
    const proactiveConf = liveConfig.proactive || constants.proactive;

    if (!proactiveConf.enabled) return;

    const waitingTime = (liveConfig.inactive_wait_time_minute || 1) * 60 * 1000;
    const maxTries = proactiveConf.maxTries !== undefined 
        ? proactiveConf.maxTries 
        : (constants.proactive?.maxTries !== undefined ? constants.proactive.maxTries : 3);

    if (proactiveTries <= maxTries) {
        log.info("Setting proactive timeout...");
        proactiveTries++;
        timeout = setTimeout(() => {
            if (!isUserSent) {
                chatbotService.sendMessage(proactiveConf.initPrompt, true);
            } else {
                chatbotService.sendMessage(proactiveConf.idlePrompt, true);
            }
        }, waitingTime);
    }
}

module.exports = { registerIpcHandlers };