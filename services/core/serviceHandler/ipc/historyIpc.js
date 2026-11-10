const { ipcMain } = require('electron');
const log = require('../../../../utils/core/logger.js');
const fileManager = require('../../../../utils/core/fileMng.js');
const chatbotService = require('../../serviceHandler.js');
const historyManager = require('../../../session/historyManager.js');

function registerHistoryIpc() {
    ipcMain.handle('get-history', () => {
        log.debug("IPC invoke 'get-history'");
        return fileManager.readGlobalHistory();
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
            await chatbotService.setActiveSession(sessionId, sessionData, filename);
        }
        return sessionData;
    });

    ipcMain.handle('new-chat-session', async () => {
        log.debug("IPC invoke 'new-chat-session' initiated physically");
        const res = await chatbotService.createNewSession();
        return { success: true, filename: res.filename };
    });

    ipcMain.handle('get-history-index', async () => {
        log.debug("IPC invoke 'get-history-index' with automatic reconciliation");
        return historyManager.reconcileHistoryIndex();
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
}

module.exports = {
    registerHistoryIpc
};