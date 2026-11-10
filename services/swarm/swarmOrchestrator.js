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

let activeSwarmAborter = null;

function abortCurrentSwarm(reason = "Người dùng yêu cầu hủy tác vụ Swarm") {
    if (typeof activeSwarmAborter === 'function') {
        log.info(`[SwarmOrchestrator] Kích hoạt abortCurrentSwarm: ${reason}`);
        activeSwarmAborter(reason);
        activeSwarmAborter = null;
        return true;
    }
    return false;
}

/**
 * Điều phối vòng đời thực thi Swarm đa đặc vụ kèm cơ chế hủy an toàn
 */
async function executeSwarm({
    swarmQuery,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI,
    estimateSessionTokens
}) {
    const runId = `swarm_${Date.now()}`;
    const abortController = new AbortController();
    const abortSignal = abortController.signal;

    globalState.setStreaming(runId, true);
    log.info(`[SwarmOrchestrator] Kích hoạt Agent Swarm cho yêu cầu: "${swarmQuery}" (runId: ${runId})`);

    let isAborted = false;
    const triggerAbort = (reason = "Người dùng yêu cầu hủy hoặc đổi phiên") => {
        if (isAborted) return;
        isAborted = true;
        log.warn(`[SwarmOrchestrator] Tác vụ Swarm bị hủy (${runId}): ${reason}`);

        try {
            abortController.abort();
        } catch (e) {
            log.warn(`[SwarmOrchestrator] Ngoại lệ khi kích hoạt abortController: ${e.message}`);
        }

        if (typeof api?.abort === 'function') {
            try {
                api.abort();
            } catch (err) {
                log.warn(`[SwarmOrchestrator] Lỗi khi gọi api.abort(): ${err.message}`);
            }
        }
    };

    activeSwarmAborter = triggerAbort;

    const isSessionActive = () => {
        try {
            if (isAborted || abortSignal.aborted) {
                return false;
            }
            const currentPath = fileManager.currentSessionHistoryPath();
            if (!currentPath) {
                triggerAbort("Không xác định được đường dẫn phiên hiện hành");
                return false;
            }
            const isSameSession = path.basename(currentPath) === sessionScope.filename;
            const isStreaming = globalState.isStreaming(runId);
            if (!isSameSession || !isStreaming) {
                triggerAbort(`Phiên không hoạt động (sameSession: ${isSameSession}, streaming: ${isStreaming})`);
                return false;
            }
            return true;
        } catch (e) {
            triggerAbort(`Ngoại lệ khi kiểm tra trạng thái phiên: ${e.message}`);
            return false;
        }
    };

    if (!isSessionActive()) {
        log.warn("[SwarmOrchestrator] Swarm bị hủy ngay trước khi bắt đầu do phiên không khả dụng.");
        activeSwarmAborter = null;
        return;
    }

    let flowsData = { flows: {} };
    if (await fs.pathExists(flowPath)) {
        flowsData = await fs.readJson(flowPath);
    } else {
        log.alert(`[SwarmOrchestrator] Không tìm thấy tệp cấu hình flow.json tại ${flowPath}`);
        activeSwarmAborter = null;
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
                historyTurns,
                abortSignal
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
                abortSignal
            });
        }

        if (isSessionActive() && !isAborted) {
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
        }

    } catch (error) {
        const isCancellation = isAborted ||
            abortSignal.aborted ||
            error.name === 'AbortError' ||
            (typeof error.message === 'string' && (error.message.includes('abort') || error.message.includes('cancelled')));

        if (isCancellation) {
            log.info(`[SwarmOrchestrator] Swarm ngắt luồng an toàn thành công (runId: ${runId}).`);
            isAborted = true;
        } else {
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
        }
    } finally {
        if (activeSwarmAborter === triggerAbort) {
            activeSwarmAborter = null;
        }

        globalState.clearStreaming(runId);

        if (isAborted || abortSignal.aborted) {
            log.info(`[SwarmOrchestrator] Tiến hành dọn dẹp trạng thái Swarm bị hủy (runId: ${runId})`);

            try {
                const currentTurns = sessionScope.getTurns();
                const cleanedTurns = currentTurns.filter(t => !t.metadata?.isSwarmInternal);
                if (cleanedTurns.length < currentTurns.length) {
                    if (typeof sessionScope.truncateTurns === 'function') {
                        sessionScope.truncateTurns(cleanedTurns.length);
                    } else if (Array.isArray(sessionScope.turns)) {
                        sessionScope.turns = cleanedTurns;
                    }
                    if (typeof sessionScope.flushImmediately === 'function') {
                        sessionScope.flushImmediately();
                    }
                }
            } catch (cleanErr) {
                log.warn(`[SwarmOrchestrator] Lỗi khi dọn dẹp turns Swarm bị hủy: ${cleanErr.message}`);
            }

            sendChatMessageToUI([
                createEnvelope({
                    type: 'swarm_step',
                    content: 'Tác vụ Swarm đã dừng theo yêu cầu.',
                    tone: 'neutral',
                    meta: {
                        isCancelled: true,
                        isDone: true,
                        isFinal: true,
                        status: 'cancelled'
                    }
                }),
                createEnvelope({
                    type: 'text',
                    content: '',
                    tone: 'neutral',
                    meta: {
                        isCancelled: true,
                        isDone: true,
                        isFinal: true
                    }
                })
            ], {}, sessionScope);
        } else {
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
}

module.exports = {
    executeSwarm,
    abortCurrentSwarm
};