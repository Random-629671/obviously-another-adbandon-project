const http = require('http');
const path = require('path');
const fs = require('fs-extra');
const log = require('../../utils/core/logger.js');
const { STT_MODEL_PATH, TTS_PIPER_MODEL, SPEECH_DAEMON_PORT, TEMP_PATH } = require('../../utils/config/pythonConfig.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');
const stateManager = require('../session/stateManager.js');

function getAuthHeader() {
    const token = process.env.INTERNAL_AUTH_TOKEN;
    return token ? { 'Authorization': `Bearer ${token}` } : {};
}

function transcribeAudio(filePath) {
    const state = stateManager.getState();
    if (state?.config?.stt?.enabled === false) {
        log.info('STT Service', 'STT is disabled in state configuration. Bypassing request.');
        return Promise.resolve(null);
    }

    return new Promise((resolve, reject) => {
        log.info('STT Service', `Requesting transcription for: ${path.basename(filePath)}`);

        const requestData = JSON.stringify({
            file_path: filePath,
            model_dir: STT_MODEL_PATH
        });

        const options = {
            hostname: '127.0.0.1',
            port: parseInt(SPEECH_DAEMON_PORT, 10),
            path: '/transcribe',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestData),
                ...getAuthHeader()
            }
        };

        const req = http.request(options, (res) => {
            let responseBody = '';
            res.on('data', (chunk) => {
                responseBody += chunk.toString();
            });

            res.on('end', () => {
                if (res.statusCode === 200) {
                    try {
                        const parsed = JSON.parse(responseBody);
                        log.info('STT Service', `Transcription successful: ${parsed.text}`);
                        resolve(parsed.text);
                    } catch (err) {
                        log.alert('STT Service Error', `Failed to parse transcription response: ${err.message}`);
                        reject(err);
                    }
                } else {
                    log.alert('STT Service Error', `HTTP ${res.statusCode}: ${responseBody}`);
                    reject(new Error(`Daemon HTTP error ${res.statusCode}: ${responseBody}`));
                }
            });
        });

        req.setTimeout(30000, () => {
            req.destroy(new Error("STT request timeout after 30 seconds"));
        });

        req.on('error', (err) => {
            log.alert('STT Service Error', `Failed to connect to Speech Daemon on port ${SPEECH_DAEMON_PORT}: ${err.message}`);
            reject(err);
        });

        req.write(requestData);
        req.end();
    });
}

async function synthesizeSpeech(segment) {
    const state = stateManager.getState();
    if (state?.config?.tts?.enabled === false) {
        log.info('TTS Service', 'TTS is disabled in state configuration. Bypassing request.');
        return null;
    }

    const { message, tone } = segment || {};

    if (!message || typeof message !== 'string' || !message.trim()) {
        throw new Error("Text to synthesize cannot be empty.");
    }

    await fs.ensureDir(TEMP_PATH);
    const uniqueId = `tts_output_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.wav`;
    const outputPath = path.join(TEMP_PATH, uniqueId);

    const constants = projectConstantsHandler.getConstantsSync();
    const ttsModel = state?.config?.tts?.model || constants.tts?.defaultModel;
    const defaultTone = constants.tts?.defaultTone || 'friendly';

    log.info(`TTS Service`, `Requesting speech synthesis for tone '${tone}'...`);

    const requestData = JSON.stringify({
        text: message,
        tone: tone || defaultTone,
        output_path: outputPath,
        model_type: ttsModel,
        model_dir: TTS_PIPER_MODEL
    });

    return new Promise((resolve, reject) => {
        const options = {
            hostname: '127.0.0.1',
            port: parseInt(SPEECH_DAEMON_PORT, 10),
            path: '/synthesize',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestData),
                ...getAuthHeader()
            }
        };

        const req = http.request(options, (res) => {
            let responseBody = '';
            res.on('data', (chunk) => {
                responseBody += chunk.toString();
            });

            res.on('end', async () => {
                if (res.statusCode === 200) {
                    try {
                        if (await fs.pathExists(outputPath)) {
                            log.info('TTS Service', 'Audio generated successfully.');
                            resolve(outputPath);
                        } else {
                            log.alert('TTS Service', 'Daemon reported success but output file is missing.');
                            reject(new Error('Output file missing'));
                        }
                    } catch (fsErr) {
                        reject(fsErr);
                    }
                } else {
                    log.alert('TTS Service Error', `HTTP ${res.statusCode}: ${responseBody}`);
                    reject(new Error(`TTS failed with HTTP ${res.statusCode}: ${responseBody}`));
                }
            });
        });

        req.setTimeout(30000, () => {
            req.destroy(new Error("TTS request timeout after 30 seconds"));
        });

        req.on('error', (err) => {
            log.alert('TTS Service Error', `Failed to connect to Speech Daemon on port ${SPEECH_DAEMON_PORT}: ${err.message}`);
            reject(err);
        });

        req.write(requestData);
        req.end();
    });
}

module.exports = { 
    transcribeAudio, 
    synthesizeSpeech 
};