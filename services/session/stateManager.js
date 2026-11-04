// @ts-check
const fileManager = require('../../utils/core/fileMng.js');
const log = require('../../utils/core/logger.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');
const projectStringHandler = require('../../utils/config/projectStringHandler.js');
const mcpHandler = require('../core/mcpHandler.js');
const { sanitizeAppConfig, validateAppConfig } = require('../../utils/core/contracts/configContract.js');
const fs = require('fs-extra');
const path = require('path');

/** @type {Record<string, any>} */
let state = {};

/**
 * Nạp trạng thái ban đầu của hệ thống, chuẩn hóa Fail-Fast tại gốc.
 * @returns {Promise<void>}
 */
async function loadInitState() {
    log.info("Loading initial state...");
    
    await projectConstantsHandler.loadConstants();
    await projectStringHandler.loadStrings();

    state.historyLite = await fileManager.readHistoryLite();
    state.interestData = await fileManager.readInterestData();
    state.notebook = await fileManager.readNotebook();
    state.example = await fileManager.readExample();

    const rawConfig = await fileManager.readConfig();
    state.config = sanitizeAppConfig(rawConfig);
    validateAppConfig(state.config);

    // Đồng bộ cấu hình ban đầu sang MCP Proxy và gắn hook reload notebook
    mcpHandler.syncConfig(state.config).catch(err => {
        log.warn("[stateManager] Failed initial config sync to MCP Proxy:", err.message);
    });
    mcpHandler.setOnNotebookReload(() => reloadState('notebook'));

    // Xác định Persona động từ Config
    const activePersonaPath = state.config?.activePersona;
    if (activePersonaPath === 'none') {
        state.persona = null;
        log.info("No Persona mode enabled. Operating with system-generic AI instruction.");
    } else {
        const targetPath = activePersonaPath 
            ? path.resolve(__dirname, '../../', activePersonaPath)
            : path.resolve(__dirname, '../../data/prompt/persona.json');

        if (await fs.pathExists(targetPath)) {
            state.persona = await fs.readJson(targetPath);
            log.info(`Active Persona successfully loaded from: ${targetPath}`);
        } else {
            log.warn(`Persona file not found at ${targetPath}. Falling back to default data/prompt/persona.json.`);
            state.persona = await fileManager.readPersona();
        }
    }
    
    log.info("Initial state loaded successfully.");
}

/**
 * Tải lại động một phân vùng trạng thái theo khóa.
 * @param {string} key
 * @returns {Promise<void>}
 */
async function reloadState(key) {
    log.info(`Reloading state '${key}'...`);
    switch (key) {
        case 'persona': {
            const activePersonaPath = state.config?.activePersona;
            if (activePersonaPath === 'none') {
                state.persona = null;
            } else {
                const targetPath = activePersonaPath 
                    ? path.resolve(__dirname, '../../', activePersonaPath)
                    : path.resolve(__dirname, '../../data/prompt/persona.json');

                if (await fs.pathExists(targetPath)) {
                    state.persona = await fs.readJson(targetPath);
                } else {
                    state.persona = await fileManager.readPersona();
                }
            }
            break;
        }
        case 'historyLite':
            state.historyLite = await fileManager.readHistoryLite();
            break;
        case 'interestData':
            state.interestData = await fileManager.readInterestData();
            break;
        case 'notebook':
            state.notebook = await fileManager.readNotebook();
            break;
        case 'example':
            state.example = await fileManager.readExample();
            break;
        case 'config': {
            const rawConfig = await fileManager.readConfig();
            state.config = sanitizeAppConfig(rawConfig);
            validateAppConfig(state.config);
            mcpHandler.syncConfig(state.config).catch(err => {
                log.warn("[stateManager] Failed to sync updated config to MCP Proxy:", err.message);
            });
            break;
        }
        case 'constants':
            await projectConstantsHandler.loadConstants();
            break;
        case 'strings':
            await projectStringHandler.loadStrings();
            break;
        default:
            log.warn(`Unknown state key: ${key}`);
            return;
    }
    log.info(`State '${key}' reloaded.`);
}

module.exports = {
    loadInitState,
    reloadState,
    getState: () => state
};