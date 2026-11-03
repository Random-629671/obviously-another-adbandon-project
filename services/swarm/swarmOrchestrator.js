const path = require('path');
const fs = require('fs-extra');
const log = require('../../utils/core/logger.js');
const projectStringHandler = require('../../utils/config/projectStringHandler.js');
const fileManager = require('../../utils/core/fileMng.js');
const globalState = require('../../utils/core/globalState.js');
const { executeStructuredSwarm } = require('./structuredSwarm.js');
const { executeUnstructuredSwarm } = require('./unstructuredSwarm.js');
const { createEnvelope } = require('../../utils/core/contracts/envelopeContract.js');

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

    const turns = sessionScope.getTurns();
    const rawHistoryTurns = turns.slice(0, turns.length - 1);
    const historyTurns = rawHistoryTurns.filter(t => !t.metadata?.isSwarmInternal);

    try {
        if (flowConfig.type === "structured") {
            await executeStructuredSwarm({
                flowConfig,
                swarmQueryCleaned,
                sessionScope,
                api,
                sendChatMessageToUI,
                isSessionActive,
                historyTurns
            });
        } else if (flowConfig.type === "unstructured") {
            await executeUnstructuredSwarm({
                flowConfig,
                swarmQueryCleaned,
                sessionScope,
                api,
                sendChatMessageToUI,
                isSessionActive,
                historyTurns
            });
        }

        const totalTokens = estimateSessionTokens(sessionScope.getTurns());
        sendChatMessageToUI([
            createEnvelope({
                type: 'text',
                content: '',
                tone: 'neutral',
                meta: {
                    isDone: true,
                    isFinal: true,
                    totalTokens
                }
            })
        ], { totalTokens }, sessionScope);

    } catch (error) {
        log.alert("[SwarmOrchestrator] Thất bại khi thực thi Agent Swarm loop", error);
        const errorMsg = projectStringHandler.getString('swarmError', error.message);
        
        sendChatMessageToUI([
            createEnvelope({
                type: 'error',
                content: errorMsg,
                tone: 'serious',
                meta: {
                    isError: true,
                    isDone: true,
                    isFinal: true
                }
            })
        ], {}, sessionScope);

        if (isSessionActive()) {
            await sessionScope.addTurn("model", errorMsg, false, [], null, null, { isError: true, type: "error" });
        }
    } finally {
        globalState.clearStreaming(runId);
        sendChatMessageToUI([
            createEnvelope({
                type: 'text',
                content: '',
                tone: 'neutral',
                meta: {
                    isDone: true,
                    isFinal: true
                }
            })
        ], {}, sessionScope);
    }
}

module.exports = {
    executeSwarm
};