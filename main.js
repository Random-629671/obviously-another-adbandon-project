const { app, BrowserWindow } = require('electron');
const path = require('path');

let chatbotService;
let log;
let registerIpcHandlers;

let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 720,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: true,
            sandbox: false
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
        console.log("Could not send chat message to UI: mainWindow is not available or destroyed.");
    }
}

app.whenReady().then(async () => {
    chatbotService = require('./services/core/serviceHandler.js');
    log = require('./utils/core/logger.js');
    registerIpcHandlers = require('./services/core/serviceHandler/ipcDispatcher.js').registerIpcHandlers;

    try {
        await chatbotService.initializeService();
        log.info("Bot is awake and ready in the UI!");
    } catch (error) {
        log.alert("CRITICAL: Failed to initialize chatbot service.", error);
        app.quit();
        return;
    }

    const window = createWindow();

    log.initLogger(sendLogToUI);
    chatbotService.registerUICallback(sendChatMessageToUI);
    registerIpcHandlers(window);

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

let isCleanedUp = false;

app.on('before-quit', async (e) => {
    if (!isCleanedUp) {
        e.preventDefault(); // Ngăn chặn thoát mặc định để thực hiện dọn dẹp bất đồng bộ an toàn
        
        const localLog = log || console;
        if (typeof localLog.warn === 'function') {
            localLog.warn("Shutting down gracefully...");
        } else {
            console.log("Shutting down gracefully...");
        }

        try {
            // Đồng bộ toàn bộ dữ liệu của các phiên lịch sử đang hoạt động xuống đĩa cứng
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
                        // Chờ tác vụ đồng bộ của mỗi phiên hoàn thành hoàn toàn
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
            // Thực hiện dọn dẹp phân tích đóng/tắt dịch vụ nếu có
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
        app.quit(); // Thoát ứng dụng sau khi hoàn tất dọn dẹp
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

process.on('uncaughtException', (error) => {
    console.error('UNCAUGHT EXCEPTION:', error);
    process.exit(1);
});