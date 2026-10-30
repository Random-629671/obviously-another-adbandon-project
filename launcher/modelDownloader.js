const fs = require('fs');
const path = require('path');
const { 
    PYTHON_PATH, 
    ROOT_DIR, 
    STT_MODEL_PATH, 
    TTS_PIPER_DIR, 
    TTS_PIPER_MODEL 
} = require('../utils/config/pythonConfig');
const { log } = require('./log');
const { runCmd } = require('./cmdRunner');

async function checkAndDownloadAiModels(pythonEnv) {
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
}

module.exports = { checkAndDownloadAiModels };