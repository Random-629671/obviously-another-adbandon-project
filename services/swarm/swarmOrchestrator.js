const path = require('path');
const fs = require('fs-extra');
const log = require('../../utils/core/logger.js');
const projectStringHandler = require('../../utils/config/projectStringHandler.js');
const fileManager = require('../../utils/core/fileMng.js');
const globalState = require('../../utils/core/globalState.js');
const stateManager = require('../session/stateManager.js');
const { executeStructuredSwarm } = require('./structuredSwarm.js');
const { executeUnstructuredSwarm } = require('./unstructuredSwarm.js');

const flowPath = path.join(__dirname, '../../data/prompt/flow.json');

async function executeSwarm({
    swarmQuery,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI,
    estimateSessionTokens
}) {
    const runId = `swarm_${Date.now()}`;
    globalState.setStreaming(runId, true);
    
    log.info(`[SwarmOrchestrator] Kích hoạt Agent Swarm cho yêu cầu: "${swarmQuery}" (runId: ${runId})`);
    
    const isSessionActive = () => {
        try {
            const currentPath = fileManager.currentSessionHistoryPath();
            if (!currentPath) return false;
            return path.basename(currentPath) === sessionScope.filename && globalState.isStreaming(runId);
        } catch (e) {
            return false;
        }
    };

    if (!isSessionActive()) {
        log.warn("[SwarmOrchestrator] Swarm aborted because session changed or stream stopped.");
        return;
    }

    let flowsData = { flows: {} };
    if (await fs.pathExists(flowPath)) {
        flowsData = await fs.readJson(flowPath);
    } else {
        log.alert(`[SwarmOrchestrator] Không tìm thấy tệp cấu hình flow.json tại ${flowPath}`);
        throw new Error(`flow.json not found at ${flowPath}`);
    }
    
    let flowName = "default";
    let swarmQueryCleaned = swarmQuery;

    const firstWord = swarmQuery.split(' ')[0];
    if (flowsData.flows && flowsData.flows[firstWord]) {
        flowName = firstWord;
        swarmQueryCleaned = swarmQuery.slice(firstWord.length).trim();
    }

    const flowConfig = flowsData.flows[flowName] || flowsData.flows["default"];
    log.info(`[SwarmOrchestrator] Thực thi luồng: "${flowName}" (loại: ${flowConfig.type})`);

    const state = stateManager.getState();
    const originalSystemPrompt = state.config.overrideSystemInstruction;
    const originalActiveAgentKey = state.config.activeAgentKey;

    const turns = sessionScope.getTurns();
    const historyTurns = turns.slice(0, turns.length - 1);
    const initialTurnsCount = sessionScope.getTurns().length;

    try {
        if (flowConfig.type === "structured") {
            await executeStructuredSwarm({
                flowConfig,
                swarmQueryCleaned,
                sessionScope,
                api,
                sendChatMessageToUI,
                isSessionActive,
                initialTurnsCount,
                historyTurns,
                originalSystemPrompt
            });
        } else if (flowConfig.type === "unstructured") {
            await executeUnstructuredSwarm({
                flowConfig,
                swarmQueryCleaned,
                sessionScope,
                api,
                sendChatMessageToUI,
                isSessionActive,
                historyTurns,
                originalSystemPrompt
            });
        }

        const totalTokens = estimateSessionTokens(sessionScope.getTurns());
        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], { totalTokens }, sessionScope);

    } catch (error) {
        log.alert("[SwarmOrchestrator] Thất bại khi thực thi Agent Swarm loop", error);
        const errorMsg = projectStringHandler.getString('swarmError', error.message);
        sendChatMessageToUI([{ tone: "serious", message: errorMsg, isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
        if (isSessionActive()) {
            await sessionScope.addTurn("model", errorMsg, false);
        }
    } finally {
        state.config.overrideSystemInstruction = originalSystemPrompt;
        state.config.activeAgentKey = originalActiveAgentKey;
        globalState.clearStreaming(runId);
        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true, isFinal: true }], {}, sessionScope);
    }
}

module.exports = {
    executeSwarm
};