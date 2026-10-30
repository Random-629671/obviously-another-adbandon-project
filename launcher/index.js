const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { 
    GET_PYTHON_ENV, 
    ROOT_DIR,
    SPEECH_DAEMON_PORT
} = require('../utils/config/pythonConfig');
const { log } = require('./log');
const { clearPort } = require('./portCleaner');
const { killProcessTree } = require('./processKiller');
const { ensureNodeModules } = require('./nodeDeps');
const { verifyUvInstalled } = require('./uvInstaller');
const { verifyLive2dLibs } = require('./live2dAssets');
const { ensurePythonVenv } = require('./pythonEnv');
const { ensurePythonDeps } = require('./pythonDeps');
const { checkAndDownloadAiModels } = require('./modelDownloader');
const { 
    setupMcpCacheEnv,
    spawnMcpProxy, 
    spawnSpeechDaemon, 
    launchApplication 
} = require('./daemons');

// Thiết lập Secret Auth Token an toàn dùng chung giữa các tiến trình cục bộ
const INTERNAL_AUTH_TOKEN = process.env.INTERNAL_AUTH_TOKEN || crypto.randomBytes(32).toString('hex');
process.env.INTERNAL_AUTH_TOKEN = INTERNAL_AUTH_TOKEN;

async function bootstrap() {
    let proxyProcess = null;
    let speechProcess = null;

    try {
        log("=== SYSTEM CHECK & LAUNCH ===");

        // Đọc cổng cấu hình thực tế từ config.json nếu có
        let mcpPort = 3001;
        let speechPort = parseInt(SPEECH_DAEMON_PORT, 10) || 5002;
        try {
            const cfgPath = path.join(ROOT_DIR, 'config.json');
            if (fs.existsSync(cfgPath)) {
                const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
                if (cfg.mcp_proxy_port) mcpPort = parseInt(cfg.mcp_proxy_port, 10);
                if (cfg.speech_daemon_port) speechPort = parseInt(cfg.speech_daemon_port, 10);
            }
        } catch (e) {}

        // 1. Dọn dẹp cổng bất đồng bộ trước khi khởi chạy
        log(`Checking and clearing ports ${mcpPort} and ${speechPort} dynamically...`);
        await Promise.all([
            clearPort(mcpPort),
            clearPort(speechPort)
        ]);

        // 2. Xác thực và cài đặt Node dependencies
        await ensureNodeModules();

        // 3. Chuẩn bị thư mục cache MCP độc lập trong data/mcpCache cho uvx và npx
        log("Configuring persistent MCP cache in data/mcpCache (uvx & npx)...");
        const mcpCacheEnv = setupMcpCacheEnv();
        Object.assign(process.env, mcpCacheEnv);

        // 4. Kiểm tra và chuẩn bị uv / uvx
        await verifyUvInstalled();

        // 5. Khởi chạy MCP Proxy Server kèm biến môi trường Cache
        proxyProcess = spawnMcpProxy(INTERNAL_AUTH_TOKEN, mcpCacheEnv);

        // 6. Kiểm tra thư viện tĩnh Live2D
        await verifyLive2dLibs();

        // 7. Kiểm tra & Chuẩn bị môi trường Python (.venv)
        await ensurePythonVenv();

        const pythonEnv = { ...GET_PYTHON_ENV(), INTERNAL_AUTH_TOKEN };

        // 8. Cài đặt các thư viện phụ thuộc Python
        await ensurePythonDeps(pythonEnv);

        // 9. Tải mô hình AI (STT/TTS) nếu được bật và chưa có sẵn
        await checkAndDownloadAiModels(pythonEnv);

        // 10. Khởi chạy Persistent Speech Daemon (FastAPI)
        speechProcess = spawnSpeechDaemon(speechPort, INTERNAL_AUTH_TOKEN, pythonEnv);

        // 11. Khởi chạy ứng dụng chính (Electron hoặc Headless)
        const appEnv = { ...process.env, ...pythonEnv, ...mcpCacheEnv, INTERNAL_AUTH_TOKEN };
        launchApplication({ proxyProcess, speechProcess, appEnv });

    } catch (err) {
        console.error("\n[CRITICAL ERROR]", err);
        try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {}
        try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
        console.log("Press any key to exit...");
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.on('data', () => process.exit(1));
    }
}

if (require.main === module) {
    bootstrap();
}

module.exports = { bootstrap };