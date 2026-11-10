const { ipcMain, dialog } = require('electron');
const log = require('../../../../utils/core/logger.js');
const fileManager = require('../../../../utils/core/fileMng.js');
const projectStringHandler = require('../../../../utils/config/projectStringHandler.js');
const chatbotService = require('../../serviceHandler.js');
const mcpHandler = require('../../mcpHandler.js');
const { getRuntimeConfig } = require('../../../../utils/mcp/internal/runtimeConfig.js');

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

    ipcMain.handle('system:get-mcp-status', async () => {
        log.debug("IPC invoke 'system:get-mcp-status'");
        try {
            const proxyStatus = await mcpHandler.getProxyStatus();
            const tools = mcpHandler.getTools();
            const runtimeConfig = getRuntimeConfig() || {};

            const sanitizedTools = tools.map(tool => ({
                name: tool.name,
                description: tool.description,
                inputSchema: tool.inputSchema,
                serverId: tool.serverId,
                serverName: tool.serverName,
                enabled: tool.enabled !== false
            }));

            return {
                success: true,
                online: Boolean(proxyStatus.online),
                status: proxyStatus.status || 'unknown',
                servers: proxyStatus.servers || [],
                tools: sanitizedTools,
                config: {
                    coding_mode_active: Boolean(runtimeConfig.coding_mode_active),
                    workspace_path: runtimeConfig.workspace_path || null
                }
            };
        } catch (error) {
            log.alert("[SystemIPC] Error fetching MCP status:", error);
            return {
                success: false,
                online: false,
                status: 'error',
                error: error.message,
                servers: [],
                tools: []
            };
        }
    });
}

module.exports = {
    registerSystemIpc
};