const { spawn, exec, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { 
    PYTHON_PATH, 
    VENV_PATH, 
    GET_PYTHON_ENV, 
    DATA_MODEL_PATH,
    STT_MODEL_PATH,
    TTS_PIPER_DIR,
    TTS_PIPER_MODEL,
    ELECTRON_PATH,
    ROOT_DIR,
    SPEECH_DAEMON_PORT
} = require('./utils/config/pythonConfig');

const IS_WIN = process.platform === 'win32';
const CONFIG_CACHE_FILE = path.join(VENV_PATH, 'installed_config.txt');

function log(msg) { console.log(`\x1b[36m[LAUNCHER]\x1b[0m ${msg}`); }

/**
 * Giải phóng cổng bất đồng bộ hoàn toàn (Non-blocking Port Clearance)
 */
function clearPort(port) {
    return new Promise((resolve) => {
        if (IS_WIN) {
            exec(`netstat -ano | findstr :${port}`, (err, stdout) => {
                if (err || !stdout) return resolve();
                const lines = stdout.split('\n');
                const killPromises = [];
                for (const line of lines) {
                    const parts = line.trim().split(/\s+/);
                    if (parts.length >= 5) {
                        const pid = parts[parts.length - 1];
                        if (parseInt(pid) > 0) {
                            killPromises.push(new Promise((res) => {
                                exec(`taskkill /F /PID ${pid}`, () => res());
                            }));
                        }
                    }
                }
                Promise.all(killPromises).then(() => resolve());
            });
        } else {
            exec(`lsof -t -i:${port}`, (err, stdout) => {
                if (err || !stdout) return resolve();
                const pids = stdout.trim();
                if (pids) {
                    exec(`kill -9 ${pids.replace(/\n/g, ' ')}`, () => resolve());
                } else {
                    resolve();
                }
            });
        }
    });
}

function runCmd(cmd, args, cwd = ROOT_DIR, env = process.env) {
    return new Promise((resolve, reject) => {
        log(`Running: ${path.basename(cmd)} ${args.join(' ')}`);
        
        const proc = spawn(cmd, args, { 
            stdio: 'inherit', 
            cwd, 
            env, 
            shell: false 
        });

        proc.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`Command exited with code ${code}`));
        });
        
        proc.on('error', err => reject(err));
    });
}

function killProcessTree(proc) {
    if (!proc || proc.pid === undefined) return;
    const pid = proc.pid;
    if (process.platform === 'win32') {
        exec(`taskkill /F /T /PID ${pid}`, (err) => {
            if (err) {
                try { proc.kill(); } catch (e) {}
            }
        });
    } else {
        try { proc.kill('SIGTERM'); } catch (e) {}
    }
}

async function verifyNodeModules() {
    log("Verifying Node modules...");
    if (!fs.existsSync(path.join(ROOT_DIR, 'node_modules'))) return false;
    
    try {
        require.resolve('electron');
        require.resolve('fs-extra'); 
        return true;
    } catch (e) {
        log("Node modules missing or broken.");
        return false;
    }
}

/**
 * Xác thực thư viện Python nội dòng (Inline Validation) không ghi file tạm ổ đĩa
 */
async function verifyPythonLibs(pythonEnv) {
    log("Verifying Python libraries (inline check)...");
    const checkScript = `
import sys
try:
    import torch, faster_whisper, piper, fastapi, uvicorn
    sys.exit(0)
except ImportError as e:
    print(f"MISSING LIBRARY: {e}")
    sys.exit(1)
`;
    try {
        await runCmd(PYTHON_PATH, ["-c", checkScript], ROOT_DIR, pythonEnv);
        return true;
    } catch (error) {
        log("Verification failed: Missing libraries.");
        return false;
    }
}

async function verifyLive2dLibs() {
    const downloadFile = (url, destPath) => {
        return new Promise((resolve, reject) => {
            const file = fs.createWriteStream(destPath);
            https.get(url, (response) => {
                if (response.statusCode === 301 || response.statusCode === 302) {
                    downloadFile(response.headers.location, destPath).then(resolve).catch(reject);
                    return;
                }

                if (response.statusCode !== 200) {
                    reject(new Error(`Tải file thất bại. Mã trạng thái: ${response.statusCode}`));
                    return;
                }

                response.pipe(file);
                file.on('finish', () => {
                    file.close();
                    resolve();
                });
            }).on('error', (err) => {
                fs.unlink(destPath, () => {});
                reject(err);
            });
        });
    }

    const libs = [
        {
            filename: 'pixi.min.js',
            url: 'https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js'
        },
        {
            filename: 'live2d.min.js',
            url: 'https://cdn.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js'
        },
        {
            filename: 'live2dcubismcore.min.js',
            url: 'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js'
        },
        {
            filename: 'index.min.js',
            url: 'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0-beta.2/dist/index.min.js'
        },
        {
            filename: 'unsafe-eval.min.js',
            url: 'https://cdn.jsdelivr.net/npm/@pixi/unsafe-eval@7/dist/unsafe-eval.min.js'
        }
    ];

    try {
        const libDir = path.join(ROOT_DIR, 'ui', 'lib');
        if (!fs.existsSync(libDir)) {
            fs.mkdirSync(libDir, { recursive: true });
        }
        console.log('[Live2D] Đang kiểm tra các thư viện tĩnh tại ui/lib/...');

        for (const lib of libs) {
            const destPath = path.join('./ui/lib', lib.filename);
            const exists = fs.existsSync(destPath);

            if (!exists) {
                console.log(`[Live2D] Thiếu file "${lib.filename}". Đang tự động tải về...`);
                try {
                    await downloadFile(lib.url, destPath);
                    console.log(`[Live2D] Tải thành công: ${lib.filename}`);
                } catch (downloadErr) {
                    console.error(`[Live2D] Thất bại khi tải ${lib.filename}:`, downloadErr.message);
                }
            }
        }
        console.log('[Live2D] Hoàn thành kiểm tra thư viện Live2D.');
    } catch (err) {
        console.error('[Live2D] Gặp lỗi trong tiến trình khởi tạo thư mục:', err);
    }
}

(async () => {
    let proxyProcess = null;
    let speechProcess = null;
    try {
        log("=== SYSTEM CHECK & LAUNCH ===");

        // Dọn dẹp cổng bất đồng bộ trước khi khởi chạy để tránh xung đột
        log("Checking and clearing ports 3001 and 5002 dynamically...");
        await Promise.all([
            clearPort(3001),
            clearPort(parseInt(SPEECH_DAEMON_PORT) || 5002)
        ]);

        // ─── KHỞI CHẠY MCP PROXY SONG SONG ĐỂ TỐI ƯU HÓA THỜI GIAN KHỞI ĐỘNG ───
        log("Starting MCP Proxy Server in parallel background process...");
        const proxyPath = path.join(ROOT_DIR, 'utils', 'mcp', 'mcpProxy.js');
        proxyProcess = spawn('node', [proxyPath], {
            stdio: 'inherit',
            cwd: ROOT_DIR,
            shell: false
        });

        proxyProcess.on('error', (err) => {
            console.error("[LAUNCHER ERROR] Failed to spawn MCP Proxy server:", err.message);
        });

        // Tiếp tục các tác vụ cấu hình hệ thống
        if (!(await verifyNodeModules())) {
            log("Installing Node modules...");
            await new Promise((resolve, reject) => {
                const npm = spawn('npm', ['install'], { stdio: 'inherit', cwd: ROOT_DIR, shell: true });
                npm.on('close', code => code === 0 ? resolve() : reject(new Error('npm install failed')));
            });
        }

        verifyLive2dLibs();

        if (!fs.existsSync(VENV_PATH)) {
            log("Creating Python Venv...");
            await runCmd('python', ['-m', 'venv', '.venv']);
        }

        const pythonEnv = GET_PYTHON_ENV();

        let currentMode = 'none';
        let targetMode = 'cpu';

        try {
            const checkCmd = IS_WIN ? 'wmic path win32_VideoController get name' : 'lspci | grep -i nvidia';
            const output = execSync(checkCmd, { stdio: 'pipe' }).toString().toLowerCase();
            if (output.includes('nvidia')) targetMode = 'gpu';
        } catch (e) {}
        
        log(`Hardware Check -> Target Mode: [${targetMode}]`);

        if (fs.existsSync(CONFIG_CACHE_FILE)) {
            currentMode = fs.readFileSync(CONFIG_CACHE_FILE, 'utf8').trim();
        }

        const areLibsIntact = await verifyPythonLibs(pythonEnv);

        if (currentMode !== targetMode || !areLibsIntact) {
            log(`Starting Dependency Installation (Mode: ${targetMode})...`);
            
            await runCmd(PYTHON_PATH, ['-m', 'pip', 'install', '--upgrade', 'pip'], ROOT_DIR, pythonEnv);
            
            const torchUrl = targetMode === 'gpu' 
                ? "https://download.pytorch.org/whl/cu118" 
                : "https://download.pytorch.org/whl/cpu";
            
            log(`Installing PyTorch (${targetMode})...`);
            await runCmd(PYTHON_PATH, ['-m', 'pip', 'install', 'torch', 'torchaudio', '--index-url', torchUrl], ROOT_DIR, pythonEnv);
            
            log("Installing AI Dependencies...");
            await runCmd(PYTHON_PATH, ['-m', 'pip', 'install', 'faster-whisper', 'piper-tts', 'huggingface_hub', 'soundfile', 'numpy', 'six', 'fastapi', 'uvicorn'], ROOT_DIR, pythonEnv);

            fs.writeFileSync(CONFIG_CACHE_FILE, targetMode);
            log("Installation Complete.");
        } else {
            log("Python Environment is healthy.");
        }

        let isSttEnabled = false;
        let isTtsEnabled = false;
        try {
            const configPath = path.join(ROOT_DIR, 'config.json');
            if (fs.existsSync(configPath)) {
                const configObj = JSON.parse(fs.readFileSync(configPath, 'utf8'));
                isSttEnabled = !!configObj?.stt?.enabled;
                isTtsEnabled = !!configObj?.tts?.enabled;
            }
        } catch (e) {
            log("Could not parse config.json, defaulting AI models check to disabled.");
        }

        const isSttReady = fs.existsSync(STT_MODEL_PATH) && fs.statSync(STT_MODEL_PATH).isDirectory() && fs.readdirSync(STT_MODEL_PATH).length > 2;
        const isTtsReady = fs.existsSync(TTS_PIPER_MODEL);

        const needsSttDownload = isSttEnabled && !isSttReady;
        const needsTtsDownload = isTtsEnabled && !isTtsReady;

        if (needsSttDownload || needsTtsDownload) {
            log("Missing active AI Models. Downloading via Python Script...");
            const dlScriptPath = path.join(ROOT_DIR, 'dl_models_temp.py');
            
            let downloadSteps = '';
            if (needsSttDownload) {
                downloadSteps += `
print(f"Downloading STT Model to: {stt_dir}")
snapshot_download(repo_id="systran/faster-whisper-small", local_dir=stt_dir)
`;
            }
            if (needsTtsDownload) {
                downloadSteps += `
print(f"Downloading TTS Model to: {tts_dir}")
os.makedirs(tts_dir, exist_ok=True)
hf_hub_download(repo_id="rhasspy/piper-voices", filename="en/en_US/amy/medium/en_US-amy-medium.onnx", local_dir=tts_dir)
hf_hub_download(repo_id="rhasspy/piper-voices", filename="en/en_US/amy/medium/en_US-amy-medium.onnx.json", local_dir=tts_dir)
`;
            }

            const safeSttPath = STT_MODEL_PATH.replace(/\\/g, '/');
            const safeTtsPath = TTS_PIPER_DIR.replace(/\\/g, '/');

            const dlScript = `
import os
from huggingface_hub import snapshot_download, hf_hub_download

stt_dir = r"${safeSttPath}"
tts_dir = r"${safeTtsPath}"
${downloadSteps}
print("Download sequence finished.")
`;
            fs.writeFileSync(dlScriptPath, dlScript);
            await runCmd(PYTHON_PATH, [dlScriptPath], ROOT_DIR, pythonEnv);
            fs.unlinkSync(dlScriptPath);
        } else {
            log("AI Models state checked (disabled or already downloaded). Proceeding...");
        }

        // ─── KHỞI CHẠY SPEECH DAEMON PHỤC VỤ TRUYỀN TẢI STT/TTS ───
        log("Starting Persistent Speech Daemon (FastAPI)...");
        const speechServerPath = path.join(ROOT_DIR, 'services', 'speech', 'speechServer.py');
        const speechArgs = [
            speechServerPath,
            '--port', SPEECH_DAEMON_PORT,
            '--host', '127.0.0.1'
        ];

        const activeSttReady = fs.existsSync(STT_MODEL_PATH) && fs.readdirSync(STT_MODEL_PATH).length > 2;
        const activeTtsReady = fs.existsSync(TTS_PIPER_MODEL);

        if (activeSttReady) {
            speechArgs.push('--preload_stt', STT_MODEL_PATH);
        }
        if (activeTtsReady) {
            speechArgs.push('--preload_tts', TTS_PIPER_MODEL);
        }

        speechProcess = spawn(PYTHON_PATH, speechArgs, {
            stdio: 'inherit',
            cwd: ROOT_DIR,
            env: pythonEnv,
            shell: false
        });

        speechProcess.on('error', (err) => {
            console.error("[LAUNCHER ERROR] Failed to spawn Speech Daemon server:", err.message);
        });

        log("Launching Application...");
        const isHeadless = process.argv.includes('--headless') || process.argv.includes('-h');

        if (isHeadless) {
            log("Launching Headless Server on Node.js...");
            const app = spawn('node', ['server.js'], { 
                stdio: 'inherit', 
                cwd: ROOT_DIR, 
                env: pythonEnv, 
                shell: false 
            });

            app.on('close', (code) => {
                log(`Headless Server closed (Code: ${code})`);
                try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {} 
                try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
                process.exit(code);
            });
        } else {
            if (!fs.existsSync(ELECTRON_PATH)) {
                try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {}
                try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
                throw new Error(`Electron binary missing at: ${ELECTRON_PATH}. Re-run npm install.`);
            }

            const app = spawn(ELECTRON_PATH, ['.'], { 
                stdio: 'inherit', 
                cwd: ROOT_DIR, 
                env: pythonEnv, 
                shell: false 
            });

            app.on('close', (code) => {
                log(`Application closed (Code: ${code})`);
                try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {} 
                try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
                process.exit(code);
            });
        }

    } catch (err) {
        console.error("\n[CRITICAL ERROR]", err);
        try { if (proxyProcess) killProcessTree(proxyProcess); } catch (e) {}
        try { if (speechProcess) killProcessTree(speechProcess); } catch (e) {} 
        console.log("Press any key to exit...");
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.on('data', () => process.exit(1));
    }
})();
