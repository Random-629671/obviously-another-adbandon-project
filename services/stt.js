const http = require('http');
const path = require('path');
const log = require('../utils/logger.js');
const { STT_MODEL_PATH, SPEECH_DAEMON_PORT } = require('../utils/pythonConfig');

function transcribeAudio(filePath) {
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
                'Content-Length': Buffer.byteLength(requestData)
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

        // Thiết lập thời gian chờ (timeout) để ngăn chặn kịch bản treo luồng vô hạn
        req.setTimeout(30000, () => {
            req.destroy(new Error("Request timeout after 30 seconds"));
        });

        req.on('error', (err) => {
            log.alert('STT Service Error', `Failed to connect to Speech Daemon on port ${SPEECH_DAEMON_PORT}. Ensure it is running.`);
            reject(err);
        });

        req.write(requestData);
        req.end();
    });
}

module.exports = { transcribeAudio };