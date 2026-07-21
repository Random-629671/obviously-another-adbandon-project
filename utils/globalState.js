/**
 * utils/globalState.js
 * Quản lý trạng thái streaming và các biến toàn cục cho từng tiến trình xử lý độc lập.
 */
class GlobalState {
    constructor() {
        this.streamingStates = new Map(); // Map lưu trữ runId -> boolean
    }

    setStreaming(runId, isStreaming) {
        this.streamingStates.set(runId, isStreaming);
    }

    isStreaming(runId) {
        return !!this.streamingStates.get(runId);
    }

    clearStreaming(runId) {
        this.streamingStates.delete(runId);
    }
}

module.exports = new GlobalState();
