const { ipcMain } = require('electron');
const log = require('../../../../utils/core/logger.js');
const chatbotService = require('../../serviceHandler.js');
const historyManager = require('../../../session/historyManager.js');
const projectStringHandler = require('../../../../utils/config/projectStringHandler.js');
const proactiveScheduler = require('../proactiveScheduler.js');
const { 
    createSendMessageRequest, 
    validateSendMessageRequest,
    ContractViolationError 
} = require('../../../../utils/core/contracts');

function registerChatIpc(mainWindow) {
    ipcMain.on('send-message', async (event, userMessage) => {
        log.debug("IPC 'send-message' payload:", userMessage);
        
        if (!mainWindow || mainWindow.isDestroyed()) {
            log.warn("Main window is not available or has been destroyed. Message skipped.");
            return;
        }

        if (!userMessage || (typeof userMessage === 'string' && !userMessage.trim())) {
            mainWindow.webContents.send('bot-response', {
                type: 'error',
                message: projectStringHandler.getString('errCatchFailed') || "Văn bản không hợp lệ.",
                meta: {}
            });
            return;
        }

        try {
            let request;
            if (typeof userMessage === 'string') {
                request = createSendMessageRequest({
                    text: userMessage.trim(),
                    source: 'main'
                });
            } else if (typeof userMessage === 'object' && userMessage !== null) {
                const textContent = userMessage.text !== undefined ? userMessage.text : (userMessage.message || '');
                request = createSendMessageRequest({
                    text: textContent,
                    attachments: Array.isArray(userMessage.attachments) ? userMessage.attachments : [],
                    sessionFilename: userMessage.sessionFilename || userMessage.filename || null,
                    source: userMessage.source || 'main',
                    meta: userMessage.meta || {}
                });
            } else {
                throw new ContractViolationError('SendMessageRequest', 'root', 'object or string', userMessage);
            }

            // Gán bí danh message để đảm bảo tương thích hoàn hảo với serviceHandler
            request.message = request.text;

            log.info(`User [${request.source}] (session: ${request.sessionFilename || 'default'}): ${request.text}`);
            mainWindow.webContents.send('bot-response', {
                type: 'text',
                message: '...',
                meta: {
                    filename: request.sessionFilename || null
                }
            });

            await chatbotService.sendMessage(request);
            proactiveScheduler.onUserMessageSent();
        } catch (err) {
            log.alert("Error handling send-message IPC:", err);
            mainWindow.webContents.send('bot-response', {
                type: 'error',
                message: err.message || "Lỗi xử lý hệ thống backend.",
                meta: {
                    isError: true,
                    filename: (typeof userMessage === 'object' && userMessage !== null) ? (userMessage.sessionFilename || userMessage.filename || null) : null
                }
            });
        }
    });

    ipcMain.handle('chat:abort-request', async (event, payload) => {
        log.info("IPC invoke 'chat:abort-request'", payload);
        let aborted = false;

        const currentSession = chatbotService.getCurrentSession ? chatbotService.getCurrentSession() : null;
        const targetSessionId = payload?.sessionId || payload?.filename || currentSession?.filename || null;

        if (chatbotService && typeof chatbotService.abortRequest === 'function') {
            try {
                const res = await chatbotService.abortRequest(targetSessionId);
                if (res) aborted = true;
            } catch (err) {
                log.warn("Lỗi khi gọi chatbotService.abortRequest:", err);
            }
        }

        try {
            const { abortCurrentSwarm } = require('../../../swarm/swarmOrchestrator.js');
            if (typeof abortCurrentSwarm === 'function') {
                const swarmAborted = abortCurrentSwarm("Người dùng nhấn nút Stop");
                if (swarmAborted) aborted = true;
            }
        } catch (err) {
            log.warn("Lỗi khi gọi abortCurrentSwarm:", err);
        }

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('bot-response', {
                type: 'text',
                message: '',
                meta: {
                    isCancelled: true,
                    isDone: true,
                    isFinal: true
                }
            });
        }

        return { success: true, aborted };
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

    ipcMain.handle('get-system-instruction', async (event, { filename }) => {
        log.debug(`IPC handle 'get-system-instruction' for ${filename}`);
        const currentSession = chatbotService.getCurrentSession ? chatbotService.getCurrentSession() : null;
        if (currentSession && typeof currentSession.getSystemInstruction === 'function') {
            return { success: true, systemInstruction: currentSession.getSystemInstruction() };
        }
        return { success: true, systemInstruction: "" };
    });

    ipcMain.handle('set-system-instruction', async (event, { filename, systemInstruction }) => {
        log.debug(`IPC handle 'set-system-instruction' for ${filename}`);
        const currentSession = chatbotService.getCurrentSession ? chatbotService.getCurrentSession() : null;
        return historyManager.updateSessionSystemInstruction(filename, systemInstruction, currentSession);
    });

    ipcMain.handle('get-active-session-token-count', () => {
        log.debug("IPC invoke 'get-active-session-token-count'");
        return chatbotService.getActiveSessionTokenCount();
    });
}

module.exports = {
    registerChatIpc
};