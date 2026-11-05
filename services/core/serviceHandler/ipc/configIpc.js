const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs-extra');
const log = require('../../../../utils/core/logger.js');
const fileManager = require('../../../../utils/core/fileMng.js');
const projectConstantsHandler = require('../../../../utils/config/projectConstantsHandler.js');
const projectStringHandler = require('../../../../utils/config/projectStringHandler.js');
const stateManager = require('../../../session/stateManager.js');
const mcpHandler = require('../../mcpHandler.js');
const chatbotService = require('../../serviceHandler.js');
const configStore = require('../../../../utils/core/storage/configStore.js');
const { writeJsonSafely } = require('../../../../utils/core/storage/jsonSafe.js');

const ROOT_DIR_PATH = configStore.ROOT_PATH;
const DATA_DIR_PATH = configStore.DATA_PATH;

function isPathInside(childPath, parentPath) {
    const resolvedChild = path.resolve(childPath);
    const resolvedParent = path.resolve(parentPath);
    const parentWithSlash = resolvedParent.endsWith(path.sep) ? resolvedParent : resolvedParent + path.sep;
    return resolvedChild === resolvedParent || resolvedChild.startsWith(parentWithSlash);
}

const WHITELIST_STATIC_CONFIG_PATHS = new Set([
    path.resolve(configStore.CONFIG_PATH),
    path.resolve(configStore.MODEL_PARAMS_PATH),
    path.resolve(configStore.PROJECT_CONSTANTS_PATH),
    path.resolve(configStore.NOTEBOOK_PATH)
]);

function isAllowedConfigPath(targetPath) {
    const resolved = path.resolve(targetPath);

    if (WHITELIST_STATIC_CONFIG_PATHS.has(resolved)) {
        return true;
    }

    const allowedPromptDir = path.resolve(DATA_DIR_PATH, 'prompt');
    const allowedUnusedDir = path.resolve(DATA_DIR_PATH, 'unused');

    if (isPathInside(resolved, allowedPromptDir) || isPathInside(resolved, allowedUnusedDir)) {
        return true;
    }

    return false;
}

function registerConfigIpc() {
    ipcMain.handle('get-project-constants', () => {
        log.debug("IPC invoke 'get-project-constants'");
        return projectConstantsHandler.getConstantsSync();
    });

    ipcMain.handle('get-project-strings', () => {
        log.debug("IPC invoke 'get-project-strings'");
        return projectStringHandler.getStringsSync();
    });

    ipcMain.handle('get-config-files', () => {
        log.debug("IPC invoke 'get-config-files'");
        return fileManager.getConfigFiles();
    });

    ipcMain.handle('get-config', () => {
        log.debug("IPC invoke 'get-config'");
        return fileManager.readConfig();
    });

    ipcMain.handle('get-config-file', async (event, filename) => {
        log.debug(`IPC invoke 'get-config-file' for: ${filename}`);
        if (!filename || typeof filename !== 'string') {
            throw new Error('Invalid filename: Must be a non-empty string.');
        }

        const targetPath = configStore.resolveConfigFilePath(filename);

        if (!isAllowedConfigPath(targetPath)) {
            log.alert(`[configIpc] Blocked attempt to read unwhitelisted configuration path: ${targetPath}`);
            throw new Error('Access denied: Path is not in the configuration whitelist.');
        }

        if (await fs.pathExists(targetPath)) {
            return fs.readJson(targetPath);
        }
        return null;
    });

    ipcMain.handle('save-config-file', async (event, payload) => {
        const filename = typeof payload === 'object' && payload !== null ? payload.filename : null;
        const data = typeof payload === 'object' && payload !== null ? payload.data : null;

        log.debug(`IPC invoke 'save-config-file' for: ${filename}`);
        if (!filename || typeof filename !== 'string') {
            return { success: false, error: 'Invalid filename: Must be a non-empty string.' };
        }

        let targetPath;
        try {
            targetPath = configStore.resolveConfigFilePath(filename);
        } catch (resolveErr) {
            return { success: false, error: resolveErr.message };
        }

        if (!isAllowedConfigPath(targetPath)) {
            log.alert(`[configIpc] Blocked attempt to write unwhitelisted configuration path: ${targetPath}`);
            return { success: false, error: `Access denied: Target path '${filename}' is not in the configuration whitelist.` };
        }

        let result = { success: false };
        try {
            result = await writeJsonSafely(targetPath, data);
        } catch (writeErr) {
            log.alert(`[configIpc] Failed to write file safely to ${targetPath}:`, writeErr);
            return { success: false, error: writeErr.message };
        }

        if (!result.success) {
            return result;
        }

        const basename = path.basename(targetPath);

        try {
            if (basename === 'config.json') {
                await stateManager.reloadState('config');
                await stateManager.reloadState('persona');
                const state = stateManager.getState();

                const api = chatbotService.getApi();
                if (api && typeof api.init === 'function') {
                    const activeTools = mcpHandler.getTools();
                    await api.init(state.config, state, activeTools);
                    log.info(`[configIpc] Re-initialized API provider and active persona on config save.`);
                }
            } else if (basename === 'model_param.json') {
                try {
                    const modelParamsHandler = require('../../../../utils/config/modelParamsHandler.js');
                    modelParamsHandler.invalidateCache();
                } catch (e) {
                    log.warn("[configIpc] Failed to invalidate modelParamsHandler cache:", e);
                }
                try {
                    await stateManager.reloadState('model_param');
                } catch (e) {
                    log.debug("[configIpc] reloadState('model_param') skipped or not registered.");
                }
            } else if (basename === 'projectConstants.json') {
                await stateManager.reloadState('constants');
            } else if (basename === 'notebook.json') {
                await stateManager.reloadState('notebook');
            } else {
                await stateManager.reloadState('persona');
            }
        } catch (reloadErr) {
            log.warn(`[configIpc] Warning: Error reloading state for '${basename}':`, reloadErr);
        }

        return result;
    });

    ipcMain.handle('get-available-personas', async () => {
        log.debug("IPC invoke 'get-available-personas'");
        const promptDir = path.resolve(DATA_DIR_PATH, 'prompt');
        const personasDir = path.join(promptDir, 'personas');
        const unusedDir = path.resolve(DATA_DIR_PATH, 'unused');

        const files = [];

        if (await fs.pathExists(personasDir)) {
            const list = await fs.readdir(personasDir);
            list.forEach(f => {
                if (f.endsWith('.json')) {
                    files.push({ name: `personas/${f}`, path: `data/prompt/personas/${f}` });
                }
            });
        }
        if (await fs.pathExists(promptDir)) {
            const list = await fs.readdir(promptDir);
            list.forEach(f => {
                if (f.startsWith('persona') && f.endsWith('.json')) {
                    files.push({ name: f, path: `data/prompt/${f}` });
                }
            });
        }
        if (await fs.pathExists(unusedDir)) {
            const list = await fs.readdir(unusedDir);
            list.forEach(f => {
                if (f.endsWith('.json')) {
                    files.push({ name: `unused/${f}`, path: `data/unused/${f}` });
                }
            });
        }

        return files;
    });
}

module.exports = {
    registerConfigIpc
};