const { ipcMain } = require('electron');
const chatbotService = require('../services/serviceHandler.js');
const fileManager = require('../utils/fileMng');
const log = require('../utils/logger');
const tts = require('../services/tts');
const stt = require('../services/stt');
const path = require('path');
const fs = require('fs-extra');
const { TEMP_PATH } = require('./pythonConfig');

let isUserSent = false, timeout = null, proactiveTries = 0;

function getLiveConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        if (fs.existsSync(configPath)) {
            return fs.readJsonSync(configPath);
        }
    } catch (e) {
        log.warn("Failed to read config.json dynamically, falling back.", e);
    }
    return {
        waiting_time: 90,
        inactive_wait_time_minute: 1,
        provider: "gemini",
        proactive: { enabled: false }
    };
}

function registerIpcHandlers(mainWindow) {
    proactiveMessageSingal();
    
    ipcMain.on('send-message', async (event, userMessage) => {
        if (!userMessage || (typeof userMessage === 'string' && !userMessage.trim())) {
            mainWindow.webContents.send('bot-response', { type: 'bot', message: "I didn't catch that. Could you please repeat?" });
            return;
        }

        const logMsg = typeof userMessage === 'string' ? userMessage : userMessage.message;
        log.info(`User: ${logMsg}`);
        mainWindow.webContents.send('bot-response', { type: 'bot', message: '...' });

        chatbotService.sendMessage(userMessage);

        clearTimeout(timeout);
        proactiveTries = 0;
        proactiveMessageSingal();
        isUserSent = true;
    });

    ipcMain.handle('get-history', () => fileManager.readGlobalHistory());
    ipcMain.handle('get-config-files', () => fileManager.getConfigFiles());
    ipcMain.handle('get-config-file', (event, filename) => fileManager.readConfigFile(filename));
    ipcMain.handle('save-config-file', (event, { filename, data }) => fileManager.writeConfigFile(filename, data));
    
    ipcMain.handle('get-history-sessions', () => fileManager.getHistorySessions());
    
    ipcMain.handle('load-history-session', async (event, filename) => {
        const sessionData = await fileManager.readHistorySession(filename);
        if (sessionData) {
            const parts = filename.replace('.json', '').split('_');
            const sessionId = parts[parts.length - 1] || 'loadedSession';
            chatbotService.setActiveSession(sessionId, sessionData, filename);
        }
        return sessionData;
    });

    ipcMain.handle('new-chat-session', () => {
        chatbotService.setActiveSession(null, null, null);
        return { success: true };
    });

    ipcMain.handle('get-config', () => fileManager.readConfig());

    ipcMain.handle('get-log-content', async () => {
        const logFilePath = log.getLogFilePath();
        try {
            return await fileManager.readFile(logFilePath, 'utf8');
        } catch (err) {
            log.alert("Could not load log file.", err);
            return "Could not load log file.";
        }
    });

    ipcMain.handle('synthesize-speech', async (event, segment) => {
        const liveConfig = await fileManager.readConfig();
        if (liveConfig?.tts?.enabled === false) {
            log.info("TTS skipped - currently disabled in configuration.");
            return null;
        }

        if (!segment || segment.message.trim() == '' || !segment.message) {
            log.warn('Text is empty or undefined.');
            return null;
        }

        try {
            const audioPath = await tts.synthesizeSpeech(segment);
            if (!audioPath) return null;

            const audioBuffer = await fs.readFile(audioPath);
            const base64Audio = `data:audio/wav;base64,${audioBuffer.toString('base64')}`;
            
            await fs.remove(audioPath);
            return base64Audio;
        } catch (error) {
            log.alert('Error synthesizing speech:', error);
            return null;
        }
    });

    ipcMain.handle('transcribe-audio', async (event, audioBuffer) => {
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
            
            const transcription = await stt.transcribeAudio(tempFilePath);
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
}

function proactiveMessageSingal() {
    const liveConfig = getLiveConfig();
    const proactiveConf = liveConfig.proactive || {
        enabled: false,
        max_tries: 3,
        init_prompt: "You loaded on user system but they didn't send any message. Try to start the conversation first.",
        idle_prompt: "User had gone for some time. Try to continue the conversation by continue/change topic or random message based on your persona."
    };

    if (!proactiveConf.enabled) return;

    const waitingTime = (liveConfig.inactive_wait_time_minute || 1) * 60 * 1000;

    if (proactiveTries <= proactiveConf.max_tries) {
        log.info("Setting proactive timeout...");
        proactiveTries++;
        timeout = setTimeout(() => {
            if (!isUserSent) {
                chatbotService.sendMessage(proactiveConf.init_prompt, true);
            } else {
                chatbotService.sendMessage(proactiveConf.idle_prompt, true);
            }
        }, waitingTime);
    }
}

module.exports = { registerIpcHandlers };