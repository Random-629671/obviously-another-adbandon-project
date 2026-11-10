const stateFacade = require('./serviceHandler/stateFacade.js');
const contextSynthesizer = require('./serviceHandler/contextSynthesizer.js');
const orchestrator = require('./orchestrator.js');
const historyManager = require('../session/historyManager.js');
const fileManager = require('../../utils/core/fileMng.js');
const log = require('../../utils/core/logger.js');
const path = require('path');

const activeRequestContexts = new Map();

async function sendMessage(message, isSystem = false) {
    const targetFilename = (typeof message === 'object' && message !== null)
        ? (message.sessionFilename || message.filename || null)
        : null;

    let currentSession = stateFacade.getCurrentSession();

    if (targetFilename) {
        // Kiểm tra tồn tại vật lý của tệp session trước khi thực thi
        const sessionData = await fileManager.readHistorySession(targetFilename);
        if (!sessionData) {
            const errorMsg = `Lỗi: Phiên làm việc '${targetFilename}' không tồn tại hoặc đã bị xóa.`;
            log.alert(`[ServiceHandler] Fail-Fast: ${errorMsg}`);
            stateFacade.sendChatMessageToUI(errorMsg, { isError: true, sender: 'bot', filename: targetFilename });
            throw new Error(errorMsg);
        }

        // Nếu phiên yêu cầu khác với phiên đang nạp trong RAM, nạp đúng phiên
        if (!currentSession || currentSession.filename !== targetFilename) {
            log.info(`[ServiceHandler] Switching active session in RAM to target: ${targetFilename}`);
            const parts = targetFilename.replace('.json', '').split('_');
            const sessionId = parts[parts.length - 1] || 'activeSession';
            await stateFacade.setActiveSession(sessionId, sessionData, targetFilename);
            currentSession = stateFacade.getCurrentSession();
        }
    } else {
        if (!currentSession) {
            const { filename } = await stateFacade.createNewSession();
            currentSession = stateFacade.getCurrentSession();
        }
    }

    await currentSession.isInited;

    if (!currentSession.filename && fileManager.currentSessionHistoryPath()) {
        currentSession.filename = path.basename(fileManager.currentSessionHistoryPath());
    }

    const sessionScope = currentSession;
    const apiInstance = stateFacade.getApi();

    const sessionKey = currentSession.filename || 'activeSession';
    const requestContext = { isAborted: false, sessionId: sessionKey };
    activeRequestContexts.set(sessionKey, requestContext);
    activeRequestContexts.set('current', requestContext);

    try {
        return await orchestrator.sendMessage({
            message,
            isSystem,
            sessionScope,
            api: apiInstance,
            uiCallback: null,
            sendChatMessageToUI: stateFacade.sendChatMessageToUI,
            requestContext
        });
    } finally {
        activeRequestContexts.delete(sessionKey);
        if (activeRequestContexts.get('current') === requestContext) {
            activeRequestContexts.delete('current');
        }
    }
}

async function abortRequest(sessionId = null) {
    log.info(`[ServiceHandler] abortRequest called for session: ${sessionId || 'all/active'}`);
    let aborted = false;

    if (sessionId && activeRequestContexts.has(sessionId)) {
        const ctx = activeRequestContexts.get(sessionId);
        if (ctx) ctx.isAborted = true;
        activeRequestContexts.delete(sessionId);
        aborted = true;
    } else {
        for (const ctx of activeRequestContexts.values()) {
            ctx.isAborted = true;
            aborted = true;
        }
        activeRequestContexts.clear();
    }

    const apiInstance = stateFacade.getApi();
    if (apiInstance && typeof apiInstance.abort === 'function') {
        const apiAborted = apiInstance.abort(sessionId);
        if (apiAborted) aborted = true;
    }

    return aborted;
}

async function rerunTurn(filename, turnIndex) {
    const apiInstance = stateFacade.getApi();
    const currentSession = stateFacade.getCurrentSession();
    return orchestrator.rerunTurn({
        filename,
        turnIndex,
        api: apiInstance,
        sendChatMessageToUI: stateFacade.sendChatMessageToUI,
        currentSession
    });
}

module.exports = {
    initializeService: stateFacade.initializeService,
    getApi: stateFacade.getApi,
    sendMessage,
    abortRequest,
    summarizeAndAnalyze: contextSynthesizer.summarizeAndAnalyze,
    registerUICallback: stateFacade.registerUICallback,
    setActiveSession: stateFacade.setActiveSession,
    createNewSession: stateFacade.createNewSession,
    getCurrentSession: stateFacade.getCurrentSession,
    getActiveSessionTokenCount: stateFacade.getActiveSessionTokenCount,
    deleteTurn: historyManager.deleteTurn,
    branchSession: historyManager.branchSession,
    editTurn: (filename, turnIndex, newText) => {
        const currentSession = stateFacade.getCurrentSession();
        return historyManager.editTurn(filename, turnIndex, newText, currentSession);
    },
    rerunTurn,
    reconcileHistoryIndex: historyManager.reconcileHistoryIndex
};