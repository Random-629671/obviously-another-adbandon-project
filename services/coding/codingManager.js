const stateManager = require('../session/stateManager.js');
const gitManager = require('./gitManager.js');
const log = require('../../utils/core/logger.js');

/**
 * Kiểm tra xem Coding Mode và Workspace Path có đang hoạt động hay không
 */
function isCodingModeActive() {
    const state = stateManager.getState();
    return !!(state.config?.coding_mode_active && state.config?.workspace_path);
}

/**
 * Lấy đường dẫn workspace hiện tại
 */
function getWorkspacePath() {
    const state = stateManager.getState();
    return state.config?.workspace_path || null;
}

/**
 * Khởi tạo Git trong không gian làm việc nếu chế độ lập trình hoạt động
 */
async function initWorkspaceGit() {
    try {
        if (!isCodingModeActive()) return;
        const workspacePath = getWorkspacePath();
        await gitManager.initWorkspaceGit(workspacePath);
    } catch (error) {
        log.warn("[CodingManager] Lỗi khởi tạo Workspace Git (được bỏ qua để bảo vệ luồng hoạt động):", error);
    }
}

/**
 * Hook tiền xử lý trước khi gửi tin nhắn của người dùng:
 * Tự động sao lưu và commit các thay đổi chưa được lưu trước đó của người dùng.
 * Được bọc phòng thủ để không bao giờ làm gián đoạn luồng gửi tin nhắn chính.
 */
async function preSendHook() {
    try {
        if (!isCodingModeActive()) return;
        const workspacePath = getWorkspacePath();
        await gitManager.commitUnstagedChanges(
            workspacePath,
            `[Coding Mode] Auto-commit: User unstaged changes before sending message`
        );
    } catch (error) {
        log.warn("[CodingManager] Lỗi trong preSendHook (được bỏ qua để tránh gián đoạn hội thoại):", error);
    }
}

/**
 * Hook hậu xử lý sau khi Agent viết hoặc vá tệp tin thông qua công cụ MCP:
 * Tự động tạo điểm khôi phục nhanh trên nhánh 'tmp'.
 * Được bọc phòng thủ để không bao giờ làm gián đoạn luồng gửi tin nhắn chính.
 */
async function postAgentWriteHook(toolName, relativePath) {
    try {
        if (!isCodingModeActive()) return;
        const workspacePath = getWorkspacePath();
        await gitManager.commitUnstagedChanges(
            workspacePath,
            `[Coding Mode] Auto-commit: Agent modified '${relativePath}' via '${toolName}'`
        );
    } catch (error) {
        log.warn("[CodingManager] Lỗi trong postAgentWriteHook (được bỏ qua để tránh gián đoạn hội thoại):", error);
    }
}

module.exports = {
    isCodingModeActive,
    getWorkspacePath,
    initWorkspaceGit,
    preSendHook,
    postAgentWriteHook
};