const fileManager = require('../../utils/core/fileMng.js');
const log = require('../../utils/core/logger.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');
const projectStringHandler = require('../../utils/config/projectStringHandler.js');
let state = {};

async function loadInitState() {
    log.info("Loading initial state...");
    
    await projectConstantsHandler.loadConstants();
    await projectStringHandler.loadStrings();

    state.persona = await fileManager.readPersona();
    state.historyLite = await fileManager.readHistoryLite();
    state.interestData = await fileManager.readInterestData();
    state.notebook = await fileManager.readNotebook();
    state.example = await fileManager.readExample();
    state.config = await fileManager.readConfig();
    log.info("Initial state loaded.");

    if (!state.persona) {
        log.alert("Persona configuration missing!");
        // Ném ngoại lệ để Main Process bắt được và thực hiện tắt an toàn
        throw new Error("Persona configuration missing! Please ensure persona.json is present in the data/prompt directory.");
    }
}

async function reloadState(key) {
    log.info(`Reloading state '${key}'...`);
    switch (key) {
        case 'persona':
            state.persona = await fileManager.readPersona();
            break;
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
        case 'config':
            state.config = await fileManager.readConfig();
            break;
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