const stateFacade = require('./serviceHandler/stateFacade.js');
const contextSynthesizer = require('./serviceHandler/contextSynthesizer.js');
const orchestrator = require('./orchestrator.js');
const historyManager = require('../session/historyManager.js');
const fileManager = require('../../utils/core/fileMng.js');
const path = require('path');

async function sendMessage(message, isSystem = false) {
    let currentSession = stateFacade.getCurrentSession();
    if (!currentSession) {
        const { filename } = await stateFacade.createNewSession();
        currentSession = stateFacade.getCurrentSession();
    }
    await currentSession.isInited;

    if (!currentSession.filename && fileManager.currentSessionHistoryPath()) {
        currentSession.filename = path.basename(fileManager.currentSessionHistoryPath());
    }

    const sessionScope = currentSession;
    const apiInstance = stateFacade.getApi();

    return orchestrator.sendMessage({
        message,
        isSystem,
        sessionScope,
        api: apiInstance,
        uiCallback: null,
        sendChatMessageToUI: stateFacade.sendChatMessageToUI
    });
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
    summarizeAndAnalyze: contextSynthesizer.summarizeAndAnalyze,
    registerUICallback: stateFacade.registerUICallback,
    setActiveSession: stateFacade.setActiveSession,
    createNewSession: stateFacade.createNewSession,
    getActiveSessionTokenCount: stateFacade.getActiveSessionTokenCount,
    deleteTurn: historyManager.deleteTurn,
    branchSession: historyManager.branchSession,
    editTurn: (filename, turnIndex, newText) => {
        const currentSession = stateFacade.getCurrentSession();
        return historyManager.editTurn(filename, turnIndex, newText, currentSession);
    },
    rerunTurn
};