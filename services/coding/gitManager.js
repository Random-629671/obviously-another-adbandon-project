const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs-extra');
const log = require('../../utils/core/logger.js');

let isGitSupported = null; // null: chưa xác định, true: khả dụng, false: không khả dụng/bị tắt
let gitQueue = Promise.resolve(); // Hàng đợi xử lý tuần tự các thao tác Git tránh va chạm lock file

/**
 * Thực thi lệnh Git bất đồng bộ dưới dạng gọi trực tiếp file thực thi (execFile)
 * Tránh lỗi bảo mật command injection và lỗi ký tự nháy kép trên các HĐH khác nhau.
 */
function runGitCommand(workspacePath, args) {
    return new Promise((resolve, reject) => {
        execFile('git', args, { cwd: workspacePath }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error(stderr.trim() || error.message));
            } else {
                resolve(stdout.trim());
            }
        });
    });
}

/**
 * Kiểm tra xem Git có sẵn trên hệ thống hay không
 */
async function checkGitAvailability() {
    if (isGitSupported !== null) return isGitSupported;
    try {
        // Chạy kiểm tra ở thư mục hiện hành của tiến trình để bảo đảm hoạt động độc lập với workspacePath
        await runGitCommand(process.cwd(), ['--version']);
        isGitSupported = true;
    } catch (err) {
        log.warn("[GitManager] Git is not installed or not available in system PATH. Disabling Git integration.");
        isGitSupported = false;
    }
    return isGitSupported;
}

/**
 * Khởi tạo Git repository và cấu hình 2 nhánh main và tmp
 */
async function initWorkspaceGit(workspacePath) {
    if (!workspacePath) return;

    try {
        if (!fs.existsSync(workspacePath)) {
            log.warn(`[GitManager] Workspace path does not exist: ${workspacePath}`);
            return;
        }

        const gitAvailable = await checkGitAvailability();
        if (!gitAvailable) {
            log.debug("[GitManager] Git integration is disabled because git is not available.");
            return;
        }

        // Kiểm tra thư mục hiện tại đã có Git Repository hay chưa
        let isRepo = false;
        try {
            const isInside = await runGitCommand(workspacePath, ['rev-parse', '--is-inside-work-tree']);
            if (isInside === 'true') {
                isRepo = true;
            }
        } catch (err) {
            // Chưa phải Git repository
        }

        if (!isRepo) {
            log.info(`[GitManager] Initializing Git repository in workspace: ${workspacePath}`);
            await runGitCommand(workspacePath, ['init']);
        }

        // Cấu hình tạm thông tin commit cục bộ nếu người dùng chưa cài đặt git config toàn cục (tránh lỗi commit thất bại)
        try {
            await runGitCommand(workspacePath, ['config', '--local', 'user.name', 'Companion AI']);
            await runGitCommand(workspacePath, ['config', '--local', 'user.email', 'companion@ai.local']);
        } catch (e) {
            // Bỏ qua nếu không thể ghi đè local config
        }

        // Kiểm tra xem đã có commit nào chưa (HEAD có hợp lệ không)
        let hasCommits = false;
        try {
            await runGitCommand(workspacePath, ['rev-parse', '--verify', 'HEAD']);
            hasCommits = true;
        } catch (err) {
            // Kho lưu trữ trống chưa có commit đầu tiên
        }

        if (!hasCommits) {
            log.info("[GitManager] Creating initial commit on the workspace...");
            await runGitCommand(workspacePath, ['commit', '--allow-empty', '-m', 'Initial commit']);
        }

        // Đổi tên nhánh mặc định hiện tại thành 'main' (nếu là master hoặc trống)
        try {
            const currentBranch = await runGitCommand(workspacePath, ['branch', '--show-current']);
            if (currentBranch === 'master' || currentBranch === '') {
                await runGitCommand(workspacePath, ['branch', '-M', 'main']);
            }
        } catch (e) {
            // Bỏ qua lỗi đổi tên nhánh
        }

        // Kiểm tra sự tồn tại của nhánh 'tmp'
        let tmpExists = false;
        try {
            const branches = await runGitCommand(workspacePath, ['branch', '--list', 'tmp']);
            if (branches.includes('tmp')) {
                tmpExists = true;
            }
        } catch (e) {}

        if (!tmpExists) {
            log.info("[GitManager] Creating 'tmp' branch branching off 'main'...");
            try {
                await runGitCommand(workspacePath, ['checkout', 'main']);
            } catch (e) {}
            await runGitCommand(workspacePath, ['checkout', '-b', 'tmp']);
        } else {
            log.debug("[GitManager] 'tmp' branch already exists. Switching active branch to 'tmp'...");
            await runGitCommand(workspacePath, ['checkout', 'tmp']);
        }

        log.info("[GitManager] Workspace Git initialization completed on 'tmp' branch.");
    } catch (err) {
        log.alert("[GitManager] Git initialization failed in workspace, disabling integration:", err);
        isGitSupported = false;
    }
}

/**
 * Thêm toàn bộ thay đổi và commit tự động lên nhánh hiện tại (tuần tự hóa qua hàng đợi gitQueue)
 */
async function commitUnstagedChanges(workspacePath, commitMessage) {
    if (!workspacePath) return;
    return new Promise((resolve) => {
        gitQueue = gitQueue.then(async () => {
            try {
                if (!fs.existsSync(workspacePath)) return;

                const gitAvailable = await checkGitAvailability();
                if (!gitAvailable) return;

                // Kiểm tra xem có thay đổi nào chưa staged hoặc unstaged không
                const status = await runGitCommand(workspacePath, ['status', '--porcelain']);
                if (!status) {
                    log.debug("[GitManager] No uncommitted changes detected in workspace.");
                    return;
                }

                log.info(`[GitManager] Automating commit to 'tmp' branch: ${commitMessage}`);
                await runGitCommand(workspacePath, ['add', '.']);
                await runGitCommand(workspacePath, ['commit', '-m', commitMessage]);
            } catch (err) {
                log.warn("[GitManager] Failed to auto-commit unstaged changes:", err);
            }
        }).finally(resolve);
    });
}

module.exports = {
    initWorkspaceGit,
    commitUnstagedChanges
};