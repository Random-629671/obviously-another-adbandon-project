const log = require('../../../utils/core/logger.js');
const { registerIpcHandlers: internalRegister } = require('./ipc/index.js');

function registerIpcHandlers(mainWindow) {
    try {
        if (!mainWindow) {
            log.info('[ipcDispatcher] Registering IPC handlers in headless/null-window mode.');
        } else {
            log.info('[ipcDispatcher] Registering IPC handlers with active browser window.');
        }
        return internalRegister(mainWindow);
    } catch (error) {
        log.alert('[ipcDispatcher] Critical failure during IPC handlers registration:', error);
        throw error;
    }
}

module.exports = {
    registerIpcHandlers
};