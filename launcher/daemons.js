const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { 
    PYTHON_PATH, 
    ROOT_DIR, 
    STT_MODEL_PATH, 
    TTS_PIPER_MODEL, 
    ELECTRON_PATH 
} = require('../utils/config/pythonConfig');
const { log } = require('./log');
const { killProcessTree } = require('./processKiller');

function setupMcpCacheEnv() {
    const cacheBase = path.join(ROOT_DIR, 'data', 'mcpCache');
    const uvCacheDir = path.join(cacheBase, 'uv', 'cache');
    const uvToolDir = path.join(cacheBase, 'uv', 'tools');
    const uvBinDir = path.join(cacheBase, 'uv', 'bin');
    const uvPythonDir = path.join(cacheBase, 'uv', 'python');
    const npmCacheDir = path.join(cacheBase, 'npm');

    try {
        fs.mkdirSync(uvCacheDir, { recursive: true });
        fs.mkdirSync(uvToolDir, { recursive: true });
        fs.mkdirSync(uvBinDir, { recursive: true });
        fs.mkdirSync(uvPythonDir, { recursive: true });
        fs.mkdirSync(npmCacheDir, { recursive: true });
    } catch (err) {
        console.error('[LAUNCHER ERROR] Failed to create MCP cache directories:', err.message);
    }

    return {
        UV_CACHE_DIR: uvCacheDir,
        UV_TOOL_DIR: uvToolDir,
        UV_TOOL_BIN_DIR: uvBinDir,
        UV_PYTHON_INSTALL_DIR: uvPythonDir,
        npm_config_cache: npmCacheDir,
        NPM_CONFIG_CACHE: npmCacheDir
    };
}

function spawnMcpProxy(authToken, mcpCacheEnv = {}) {
    log("Starting MCP Proxy Server in background process...");
    const proxyPath = path.join(ROOT_DIR, 'utils', 'mcp', 'mcpProxy.js');
    const proxyProcess = spawn('node', [proxyPath], {
        stdio: 'inherit',
        cwd: ROOT_DIR,
        env: { 
            ...process.env, 
            ...mcpCacheEnv, 
            INTERNAL_AUTH_TOKEN: authToken 
        },
        shell: false
    });

    proxyProcess.on('error', (err) => {
        console.error("[LAUNCHER ERROR] Failed to spawn MCP Proxy server:", err.message);
    });

    return proxyProcess;
}

function spawnSpeechDaemon(speechPort, authToken, pythonEnv) {
    log("Starting Persistent Speech Daemon (FastAPI)...");
    const speechServerPath = path.join(ROOT_DIR, 'services', 'speech', 'speechServer.py');
    const speechArgs = [
        speechServerPath,
        '--port', String(speechPort),
        '--host', '127.0.0.1',
        '--auth_token', authToken
    ];

    const activeSttReady = fs.existsSync(STT_MODEL_PATH) && fs.readdirSync(STT_MODEL_PATH).length > 2;
    const activeTtsReady = fs.existsSync(TTS_PIPER_MODEL);

    if (activeSttReady) {
        speechArgs.push('--preload_stt', STT_MODEL_PATH);
    }
    if (activeTtsReady) {
        speechArgs.push('--preload_tts', TTS_PIPER_MODEL);
    }

    const speechProcess = spawn(PYTHON_PATH, speechArgs, {
        stdio: 'inherit',
        cwd: ROOT_DIR,
        env: pythonEnv,
        shell: false
    });

    speechProcess.on('error', (err) => {
        console.error("[LAUNCHER ERROR] Failed to spawn Speech Daemon server:", err.message);
    });

    return speechProcess;
}

function launchApplication({ proxyProcess, speechProcess, appEnv }) {
    log("Launching Application...");
    const isHeadless = process.argv.includes('--headless') || process.argv.includes('-h');

    if (isHeadless) {
        log("Launching Headless Server on Node.js...");
        const app = spawn('node', ['server.js'], { 
            stdio: 'inherit', 
            cwd: ROOT_DIR, 
            env: appEnv, 
            shell: false 
        });

        app.on('close', (code) => {
            log(`Headless Server closed (Code: ${code})`);
            try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {} 
            try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
            process.exit(code);
        });
        return app;
    } else {
        if (!fs.existsSync(ELECTRON_PATH)) {
            try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {}
            try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
            throw new Error(`Electron binary missing at: ${ELECTRON_PATH}. Re-run npm install.`);
        }

        const app = spawn(ELECTRON_PATH, ['.', '--remote-debugging-port=16161'], { 
            stdio: 'inherit', 
            cwd: ROOT_DIR, 
            env: appEnv, 
            shell: false 
        });

        app.on('close', (code) => {
            log(`Application closed (Code: ${code})`);
            try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {} 
            try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
            process.exit(code);
        });
        return app;
    }
}

module.exports = {
    setupMcpCacheEnv,
    spawnMcpProxy,
    spawnSpeechDaemon,
    launchApplication
};