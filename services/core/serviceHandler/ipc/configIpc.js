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
const { writeJsonSafely } = require('../../../../utils/core/storage/jsonSafe.js');

const ROOT_DIR_PATH = path.resolve(__dirname, '../../../../');
const DATA_DIR_PATH = path.resolve(ROOT_DIR_PATH, 'data');

function isPathInside(childPath, parentPath) {
    const resolvedChild = path.resolve(childPath);
    const resolvedParent = path.resolve(parentPath);
    const parentWithSlash = resolvedParent.endsWith(path.sep) ? resolvedParent : resolvedParent + path.sep;
    return resolvedChild === resolvedParent || resolvedChild.startsWith(parentWithSlash);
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
            throw new Error('Invalid filename');
        }

        const basename = path.basename(filename);

        if (basename === 'projectConstants.json') {
            const targetPath = path.resolve(ROOT_DIR_PATH, 'data/projectConstants.json');
            return fs.readJson(targetPath);
        } else if (basename === 'notebook.json') {
            const targetPath = path.resolve(ROOT_DIR_PATH, 'data/prompt/notebook.json');
            return fs.readJson(targetPath);
        }

        const resolvedPath = path.resolve(ROOT_DIR_PATH, filename);
        if (!isPathInside(resolvedPath, ROOT_DIR_PATH)) {
            throw new Error('Access denied: Path traversal detected.');
        }

        const allowedPromptDir = path.resolve(DATA_DIR_PATH, 'prompt');
        const allowedUnusedDir = path.resolve(DATA_DIR_PATH, 'unused');

        if (isPathInside(resolvedPath, allowedPromptDir) || isPathInside(resolvedPath, allowedUnusedDir)) {
            if (await fs.pathExists(resolvedPath)) {
                return fs.readJson(resolvedPath);
            }
            return null;
        }

        return fileManager.readConfigFile(basename);
    });

    ipcMain.handle('save-config-file', async (event, { filename, data }) => {
        log.debug(`IPC invoke 'save-config-file' for: ${filename}`);
        if (!filename || typeof filename !== 'string') {
            return { success: false, error: 'Invalid filename' };
        }

        let result = { success: false };
        const basename = path.basename(filename);

        if (basename === 'projectConstants.json') {
            const targetPath = path.resolve(ROOT_DIR_PATH, 'data/projectConstants.json');
            try {
                result = await writeJsonSafely(targetPath, data);
                if (result.success) {
                    await stateManager.reloadState('constants');
                }
            } catch (err) {
                log.alert("Failed to write custom projectConstants", err);
            }
        } else if (basename === 'notebook.json') {
            const targetPath = path.resolve(ROOT_DIR_PATH, 'data/prompt/notebook.json');
            try {
                result = await writeJsonSafely(targetPath, data);
                if (result.success) {
                    await stateManager.reloadState('notebook');
                }
            } catch (err) {
                log.alert("Failed to write custom notebook", err);
            }
        } else {
            const resolvedPath = path.resolve(ROOT_DIR_PATH, filename);
            if (!isPathInside(resolvedPath, DATA_DIR_PATH)) {
                log.alert(`Blocked attempt to write outside data directory: ${resolvedPath}`);
                return { success: false, error: 'Access denied: Invalid file path.' };
            }

            const allowedPromptDir = path.resolve(DATA_DIR_PATH, 'prompt');
            const allowedUnusedDir = path.resolve(DATA_DIR_PATH, 'unused');

            if (isPathInside(resolvedPath, allowedPromptDir) || isPathInside(resolvedPath, allowedUnusedDir)) {
                try {
                    result = await writeJsonSafely(resolvedPath, data);
                    if (result.success) {
                        await stateManager.reloadState('persona');
                    }
                } catch (err) {
                    log.alert(`Failed to write custom persona file at ${resolvedPath}`, err);
                }
            } else {
                result = await fileManager.writeConfigFile(basename, data);
            }
        }
        
        if (basename === 'config.json') {
            try {
                await stateManager.reloadState('config');
                const state = stateManager.getState();
                await stateManager.reloadState('persona');

                const api = chatbotService.getApi();
                if (api && typeof api.init === 'function') {
                    const activeTools = mcpHandler.getTools();
                    await api.init(state.config, state, activeTools);
                    log.info(`[IPC Dispatcher] Re-initialized API provider and active persona.`);
                }
            } catch (e) {
                log.warn("[IPC Dispatcher] Error re-initializing API tools on config save:", e);
            }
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