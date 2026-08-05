const stateManager = require('../../session/stateManager.js');
const Session = require('../../session/session.js');
const log = require('../../../utils/core/logger.js');
const fileManager = require('../../../utils/core/fileMng.js');
const path = require('path');
const mcpHandler = require('../mcpHandler.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const orchestrator = require('../orchestrator.js');
const agentManager = require('../../swarm/agentManager.js');
const codingManager = require('../../coding/codingManager.js');

let currentSession = null;
let uiCallback = null;
let api = null;

function registerUICallback(callback) {
    uiCallback = callback;
}

function getApi() {
    return api;
}

function setApi(newApi) {
    api = newApi;
}

function getCurrentSession() {
    return currentSession;
}

function setCurrentSession(session) {
    currentSession = session;
}

function sendChatMessageToUI(segments, meta = {}, session = null) {
    if (uiCallback) {
        const enrichedMeta = {
            ...meta,
            filename: session ? session.filename : (currentSession ? currentSession.filename : null)
        };
        uiCallback('bot', segments, enrichedMeta);
    } else {
        log.warn("No UI callback registered.");
    }
}

function getActiveSessionTokenCount() {
    return currentSession ? orchestrator.estimateSessionTokens(currentSession.getTurns()) : 0;
}

async function createNewSession() {
    log.debug("createNewSession called directly");
    currentSession = new Session();
    await currentSession.isInited;
    const filename = path.basename(fileManager.currentSessionHistoryPath());
    currentSession.filename = filename;
    log.debug(`createNewSession physically built: ${filename}`);
    return { filename };
}

async function initializeService() {
    await stateManager.loadInitState();
    const state = stateManager.getState();
    const constants = projectConstantsHandler.getConstantsSync();
    
    // Tự động khởi tạo Git cấu trúc nhánh nếu đang ở trong chế độ Coding Mode
    codingManager.initWorkspaceGit().catch(err => {
        log.warn("[stateFacade] Failed to initialize Git in workspace during startup:", err);
    });

    const provider = state.config?.provider || constants.defaults?.provider || "gemini";
    log.info(`Initializing generalized service with provider: ${provider}`);

    try {
        await agentManager.ensureDefaultAgents();

        const mcpInitPromise = mcpHandler.initialize();

        switch (provider) {
            case "gemini":
                const GeminiProvider = require('../../apis/gemini.js');
                api = new GeminiProvider();
                break;
            case "openai":
                const OpenAIProvider = require('../../apis/openai.js');
                api = new OpenAIProvider();
                break;
            case "nvidia":
                const NvidiaProvider = require('../../apis/nvidia.js');
                api = new NvidiaProvider();
                break;
            default:
                log.alert(`Unsupported provider specified: ${provider}`);
                throw new Error(`Unsupported provider: ${provider}`);
        }

        await mcpInitPromise;
        const mcpTools = mcpHandler.getTools();
        await api.init(state.config, state, mcpTools);
    } catch (error) {
        log.alert("Failed to dynamically initialize api provider with MCP", error);
        throw error;
    }
}

function setActiveSession(sessionId, sessionData, filename = null) {
    log.debug(`setActiveSession configured for id: ${sessionId}, filename: ${filename}`);
    currentSession = new Session(sessionId, filename);
    if (sessionData && sessionData.turns) {
        currentSession.turns = sessionData.turns;
    }

    // Tự động kích hoạt kiểm tra/khởi tạo Git khi người dùng chuyển đổi phiên làm việc
    codingManager.initWorkspaceGit().catch(err => {
        log.warn("[stateFacade] Failed to initialize Git in workspace on session activation:", err);
    });
}

module.exports = {
    registerUICallback,
    getApi,
    setApi,
    getCurrentSession,
    setCurrentSession,
    sendChatMessageToUI,
    getActiveSessionTokenCount,
    createNewSession,
    initializeService,
    setActiveSession
};