/**
 * Quản lý tham chiếu trạng thái phiên đang hoạt động trên RAM
 */
let currentSessionHistoryPath = null;
let activeSessionCache = null;

function getCurrentSessionHistoryPath() {
    return currentSessionHistoryPath;
}

function setCurrentSessionHistoryPath(pathValue) {
    currentSessionHistoryPath = pathValue;
}

function getActiveSessionCache() {
    return activeSessionCache;
}

function setActiveSessionCache(cacheValue) {
    activeSessionCache = cacheValue;
}

function clearActiveSession() {
    currentSessionHistoryPath = null;
    activeSessionCache = null;
}

module.exports = {
    getCurrentSessionHistoryPath,
    setCurrentSessionHistoryPath,
    getActiveSessionCache,
    setActiveSessionCache,
    clearActiveSession
};