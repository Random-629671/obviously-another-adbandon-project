const { ipcMain, dialog } = require('electron');
const log = require('../../../../utils/core/logger.js');
const fileManager = require('../../../../utils/core/fileMng.js');
const projectStringHandler = require('../../../../utils/config/projectStringHandler.js');
const chatbotService = require('../../serviceHandler.js');

function registerSystemIpc(mainWindow) {
    ipcMain.handle('show-confirm-dialog', async (event, { message, detail, confirmLabel, cancelLabel }) => {
        log.debug("IPC invoke 'show-confirm-dialog'");
        const result = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            buttons: [
                confirmLabel || projectStringHandler.getString('confirmLabel') || 'OK',
                cancelLabel || projectStringHandler.getString('cancelLabel') || 'Cancel'
            ],
            defaultId: 0,
            cancelId: 1,
            message: message || '',
            detail: detail || '',
            noLink: true
        });
        return result.response === 0;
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

module.exports = {
    registerSystemIpc
};