const { app, BrowserWindow } = require('electron');
const path = require('path');

let chatbotService;
let log;
let registerIpcHandlers;

let mainWindow = null;
const isHeadless = process.argv.includes('--headless');

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 720,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: true,
            sandbox: false,
            backgroundThrottling: false
        }
    });

    mainWindow.loadFile(path.join(__dirname, './ui/index.html'));
    
    mainWindow.on('closed', function () {
        mainWindow = null;
    });

    return mainWindow;
}

function sendLogToUI(logMessage) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('log-update', logMessage);
    }
}

function sendChatMessageToUI(senderOrEnvelope, message, meta) {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
        if (typeof senderOrEnvelope === 'object' && senderOrEnvelope !== null && !Array.isArray(senderOrEnvelope) && senderOrEnvelope.type && senderOrEnvelope.id) {
            mainWindow.webContents.send('bot-response', { type: 'bot', message: senderOrEnvelope, meta: message || meta });
        } else if (Array.isArray(senderOrEnvelope)) {
            mainWindow.webContents.send('bot-response', { type: 'bot', message: senderOrEnvelope, meta: message || meta });
        } else {
            mainWindow.webContents.send('bot-response', { type: senderOrEnvelope, message: message, meta: meta });
        }
    } else {
        const localLog = log || console;
        if (typeof localLog.warn === 'function') {
            localLog.warn("Could not send chat message to UI: mainWindow is not available or destroyed.");
        } else {
            console.warn("Could not send chat message to UI: mainWindow is not available or destroyed.");
        }
    }
}

app.whenReady().then(async () => {
    chatbotService = require('./services/core/serviceHandler.js');
    log = require('./utils/core/logger.js');
    registerIpcHandlers = require('./services/core/serviceHandler/ipcDispatcher.js').registerIpcHandlers;

    try {
        await chatbotService.initializeService();
        const startMessage = isHeadless 
            ? "Bot is awake and ready in Headless CLI mode!" 
            : "Bot is awake and ready in the UI!";
        log.info(startMessage);
    } catch (error) {
        log.alert("CRITICAL: Failed to initialize chatbot service.", error);
        app.quit();
        return;
    }

    if (!isHeadless) {
        const window = createWindow();
        log.initLogger(sendLogToUI);
        chatbotService.registerUICallback(sendChatMessageToUI);
        registerIpcHandlers(window);
    } else {
        log.initLogger((msg) => {
            console.log(`[Headless Log] ${typeof msg === 'object' ? JSON.stringify(msg) : msg}`);
        });
        chatbotService.registerUICallback((senderOrEnvelope, message, meta) => {
            console.log('[Headless Chat]', senderOrEnvelope, message, meta);
        });
        try {
            registerIpcHandlers(null);
        } catch (ipcErr) {
            console.warn('[Headless] IPC handlers skipped or partial in headless mode:', ipcErr.message);
        }
    }

    app.on('activate', function () {
        if (!isHeadless && BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

let isCleanedUp = false;

app.on('before-quit', async (e) => {
    if (!isCleanedUp) {
        e.preventDefault();
        
        const localLog = log || console;
        if (typeof localLog.warn === 'function') {
            localLog.warn("Shutting down gracefully...");
        } else {
            console.log("Shutting down gracefully...");
        }

        try {
            const Session = require('./services/session/session.js');
            if (Session && Session.activeSessions && Session.activeSessions.size > 0) {
                const message = `Flushing ${Session.activeSessions.size} active session(s) before quit...`;
                if (typeof localLog.info === 'function') {
                    localLog.info(message);
                } else {
                    console.log(message);
                }

                for (const session of Session.activeSessions) {
                    try {
                        await session.flushImmediately();
                    } catch (sessionErr) {
                        const errMsg = `Error flushing session ${session.sessionId} during shutdown:`;
                        if (typeof localLog.alert === 'function') {
                            localLog.alert(errMsg, sessionErr);
                        } else {
                            console.error(errMsg, sessionErr);
                        }
                    }
                }
            }
        } catch (err) {
            const errMsg = "Error during shutdown session flush:";
            if (typeof localLog.alert === 'function') {
                localLog.alert(errMsg, err);
            } else {
                console.error(errMsg, err);
            }
        }

        try {
            if (chatbotService && typeof chatbotService.cleanup === 'function') {
                await chatbotService.cleanup();
            }
        } catch (err) {
            const errMsg = "Error during chatbot service cleanup:";
            if (typeof localLog.alert === 'function') {
                localLog.alert(errMsg, err);
            } else {
                console.error(errMsg, err);
            }
        }

        isCleanedUp = true;
        app.quit();
    }
});

app.on('window-all-closed', () => {
    if (!isHeadless && process.platform !== 'darwin') {
        app.quit();
    }
});

process.on('uncaughtException', (error) => {
    const localLog = log || console;
    if (typeof localLog.alert === 'function') {
        localLog.alert('CRITICAL UNCAUGHT EXCEPTION:', error);
    } else {
        console.error('CRITICAL UNCAUGHT EXCEPTION:', error);
    }
    process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
    const localLog = log || console;
    if (typeof localLog.alert === 'function') {
        localLog.alert('CRITICAL UNHANDLED PROMISE REJECTION:', reason);
    } else {
        console.error('CRITICAL UNHANDLED PROMISE REJECTION:', reason);
    }
});