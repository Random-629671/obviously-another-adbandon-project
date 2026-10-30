const { registerCodingIpc } = require('./codingIpc.js');
const { registerSystemIpc } = require('./systemIpc.js');
const { registerSpeechIpc } = require('./speechIpc.js');
const { registerChatIpc } = require('./chatIpc.js');
const { registerHistoryIpc } = require('./historyIpc.js');
const { registerConfigIpc } = require('./configIpc.js');

/**
 * Đăng ký tập trung tất cả các kênh giao tiếp IPC từ Electron Renderer
 */
function registerIpcHandlers(mainWindow) {
    registerCodingIpc(mainWindow);
    registerSystemIpc(mainWindow);
    registerSpeechIpc();
    registerChatIpc(mainWindow);
    registerHistoryIpc();
    registerConfigIpc();
}

module.exports = {
    registerIpcHandlers
};