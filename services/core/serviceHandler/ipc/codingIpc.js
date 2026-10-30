const { ipcMain, dialog } = require('electron');
const log = require('../../../../utils/core/logger.js');
const historyManager = require('../../../session/historyManager.js');

function registerCodingIpc(mainWindow) {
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
}

module.exports = {
    registerCodingIpc
};