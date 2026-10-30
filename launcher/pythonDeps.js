const { execSync } = require('child_process');
const fs = require('fs');
const { PYTHON_PATH, ROOT_DIR } = require('../utils/config/pythonConfig');
const { log } = require('./log');
const { runCmd } = require('./cmdRunner');
const { CONFIG_CACHE_FILE } = require('./pythonEnv');

const IS_WIN = process.platform === 'win32';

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

function detectHardwareTargetMode() {
    let targetMode = 'cpu';
    try {
        const checkCmd = IS_WIN ? 'wmic path win32_VideoController get name' : 'lspci | grep -i nvidia';
        const output = execSync(checkCmd, { stdio: 'pipe' }).toString().toLowerCase();
        if (output.includes('nvidia')) targetMode = 'gpu';
    } catch (e) {}
    return targetMode;
}

async function ensurePythonDeps(pythonEnv) {
    const targetMode = detectHardwareTargetMode();
    log(`Hardware Check -> Target Mode: [${targetMode}]`);

    let currentMode = 'none';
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
}

module.exports = {
    verifyPythonLibs,
    detectHardwareTargetMode,
    ensurePythonDeps
};