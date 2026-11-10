const { ipcMain, dialog } = require('electron');
const log = require('../../../../utils/core/logger.js');
const historyManager = require('../../../session/historyManager.js');
const configStore = require('../../../../utils/core/storage/configStore.js');
const { syncRuntimeConfig } = require('../../../../utils/mcp/internal/runtimeConfig.js');
const mcpHandler = require('../../mcpHandler.js');
const stateManager = require('../../../session/stateManager.js');
const fileManager = require('../../../../utils/core/fileMng.js');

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
        if (!payload || !payload.filename) {
            return { success: false, error: "Missing filename" };
        }
        return historyManager.updateCodingMetadata(payload);
    });

    ipcMain.handle('coding:update-workspace-settings', async (event, payload = {}) => {
        log.info("[CodingIPC] Invoke 'coding:update-workspace-settings'", payload);
        const { coding_mode_active, workspace_path, filename, systemPrompt, note, title } = payload;
        const isActive = Boolean(coding_mode_active);
        const safePath = isActive ? (workspace_path || "") : "";

        try {
            // Kiểm tra tính hợp lệ của tệp phiên nếu có truyền filename
            if (filename) {
                const sessionData = await fileManager.readHistorySession(filename);
                if (!sessionData) {
                    log.warn(`[CodingIPC] Bỏ qua update-workspace-settings vì tệp phiên không tồn tại: ${filename}`);
                    return { success: false, error: `Phiên làm việc '${filename}' không tồn tại trên đĩa.` };
                }
            }

            // 1. Cập nhật đĩa atomic qua configStore
            const configResult = await configStore.updateConfig({
                coding_mode_active: isActive,
                workspace_path: safePath
            });

            if (!configResult.success) {
                log.alert("[CodingIPC] Failed to save config:", configResult.error);
            }

            // 2. Cập nhật Single Source of Truth trong stateManager
            try {
                const state = typeof stateManager.getState === 'function' ? stateManager.getState() : stateManager.state;
                if (state && state.config) {
                    state.config.coding_mode_active = isActive;
                    state.config.workspace_path = safePath;
                }
            } catch (err) {
                log.warn("[CodingIPC] Warning updating stateManager cache:", err.message);
            }

            // 3. Cập nhật RAM state của runtimeConfig trong utils
            syncRuntimeConfig({
                coding_mode_active: isActive,
                workspace_path: safePath
            });

            // 4. Đồng bộ REST API sang MCP Proxy (port 3001)
            await mcpHandler.syncConfig({
                coding_mode_active: isActive,
                workspace_path: safePath
            });

            // 5. Cập nhật metadata phiên coding nếu có filename
            if (filename) {
                await historyManager.updateCodingMetadata({
                    filename,
                    title,
                    allowedDir: safePath,
                    note,
                    systemPrompt
                });
            }

            return { success: true };
        } catch (error) {
            log.alert("[CodingIPC] Error executing 'coding:update-workspace-settings':", error);
            return { success: false, error: error.message };
        }
    });
}

module.exports = {
    registerCodingIpc
};