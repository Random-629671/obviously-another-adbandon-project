const fs = require('fs-extra');
const log = require('../utils/logger');
const path = require('path');
const http = require('http');
const stateManager = require('./stateManager');
const { TTS_PIPER_MODEL, SPEECH_DAEMON_PORT, TEMP_PATH } = require('../utils/pythonConfig');
const projectConstantsHandler = require('../utils/projectConstantsHandler');

async function synthesizeSpeech(segment) {
    return new Promise(async (resolve, reject) => {
        const { message, tone } = segment;

        if (!message || !message.trim()) {
            return reject(new Error("Text to synthesize cannot be empty."));
        }

        await fs.ensureDir(TEMP_PATH);
        const uniqueId = `tts_output_${Date.now()}.wav`;
        const outputPath = path.join(TEMP_PATH, uniqueId);

        const state = stateManager.getState();
        const constants = projectConstantsHandler.getConstantsSync();
        
        // Tách biệt và dọn dẹp các fallback tts mặc định sang Constants [H]
        const ttsModel = state?.config?.tts?.model || constants.tts?.defaultModel || 'piper';
        const defaultTone = constants.tts?.defaultTone || 'friendly';

        log.info(`TTS Service`, `Requesting speech synthesis for tone '${tone}'...`);

        const requestData = JSON.stringify({
            text: message,
            tone: tone || defaultTone,
            output_path: outputPath,
            model_type: ttsModel,
            model_dir: TTS_PIPER_MODEL
        });

        const options = {
            hostname: '127.0.0.1',
            port: parseInt(SPEECH_DAEMON_PORT, 10),
            path: '/synthesize',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestData)
            }
        };

        const req = http.request(options, (res) => {
            let responseBody = '';
            res.on('data', (chunk) => {
                responseBody += chunk.toString();
            });

            res.on('end', async () => {
                if (res.statusCode === 200) {
                    if (await fs.pathExists(outputPath)) {
                        log.info('TTS Service', 'Audio generated successfully.');
                        resolve(outputPath);
                    } else {
                        log.alert('TTS Service', 'Daemon reported success but output file is missing.');
                        reject(new Error('Output file missing'));
                    }
                } else {
                    log.alert('TTS Service Error', `HTTP ${res.statusCode}: ${responseBody}`);
                    reject(new Error(`TTS failed: ${responseBody}`));
                }
            });
        });

        // Thiết lập thời gian chờ (timeout) để ngăn chặn kịch bản treo luồng vô hạn
        req.setTimeout(30000, () => {
            req.destroy(new Error("Request timeout after 30 seconds"));
        });

        req.on('error', (err) => {
            log.alert('TTS Service Error', `Failed to connect to Speech Daemon on port ${SPEECH_DAEMON_PORT}. Ensure it is running.`);
            reject(err);
        });

        req.write(requestData);
        req.end();
    });
}

module.exports = { synthesizeSpeech };