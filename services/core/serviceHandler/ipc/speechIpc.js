const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs-extra');
const log = require('../../../../utils/core/logger.js');
const speechClient = require('../../../speech/speechClient.js');
const fileManager = require('../../../../utils/core/fileMng.js');
const stateManager = require('../../../session/stateManager.js');
const { TEMP_PATH } = require('../../../../utils/config/pythonConfig.js');

async function getEffectiveConfig() {
    try {
        const stateConfig = stateManager.getState()?.config;
        if (stateConfig && (stateConfig.tts !== undefined || stateConfig.stt !== undefined)) {
            return stateConfig;
        }
    } catch (e) {
        log.debug('speechIpc: RAM config cache not accessible, reading disk config.');
    }

    try {
        return await fileManager.readConfig();
    } catch (e) {
        log.warn('speechIpc: failed to read disk config:', e.message);
        return {};
    }
}

function registerSpeechIpc() {
    ipcMain.handle('synthesize-speech', async (event, segment) => {
        log.debug(`IPC invoke 'synthesize-speech': ${JSON.stringify(segment)}`);
        
        const liveConfig = await getEffectiveConfig();
        const isTtsEnabled = liveConfig?.tts?.enabled === true;
        if (!isTtsEnabled) {
            log.info("TTS skipped - currently disabled in configuration.");
            return {
                success: false,
                enabled: false,
                message: "TTS is currently disabled in configuration."
            };
        }

        if (!segment || !segment.message || typeof segment.message !== 'string' || segment.message.trim() === '') {
            log.warn('Text is empty or undefined.');
            return {
                success: false,
                enabled: true,
                message: "Text is empty or undefined."
            };
        }

        let audioPath = null;
        try {
            audioPath = await speechClient.synthesizeSpeech(segment);
            if (!audioPath) {
                return {
                    success: false,
                    enabled: false,
                    message: "Speech synthesis was skipped or returned no audio."
                };
            }

            const audioBuffer = await fs.readFile(audioPath);
            return {
                success: true,
                enabled: true,
                data: `data:audio/wav;base64,${audioBuffer.toString('base64')}`
            };
        } catch (error) {
            log.alert('Error synthesizing speech:', error.message || error);
            return {
                success: false,
                enabled: true,
                error: error.message || "Error synthesizing speech."
            };
        } finally {
            if (audioPath) {
                try {
                    await fs.remove(audioPath);
                } catch (cleanupErr) {
                    log.warn(`Failed to clean up temporary audio file: ${audioPath}`, cleanupErr.message);
                }
            }
        }
    });

    ipcMain.handle('transcribe-audio', async (event, audioBuffer) => {
        log.debug("IPC invoke 'transcribe-audio'");
        
        const liveConfig = await getEffectiveConfig();
        const isSttEnabled = liveConfig?.stt?.enabled === true;
        if (!isSttEnabled) {
            log.info("STT skipped - currently disabled in configuration.");
            return {
                success: false,
                enabled: false,
                message: "STT is currently disabled in configuration."
            };
        }

        if (!audioBuffer || audioBuffer.length === 0) {
            return {
                success: false,
                enabled: true,
                message: "Audio buffer is empty."
            };
        }

        await fs.ensureDir(TEMP_PATH);
        const tempFilePath = path.join(TEMP_PATH, `temp_rec_${Date.now()}.webm`);
        try {
            const buffer = Buffer.from(audioBuffer);
            await fs.writeFile(tempFilePath, buffer);
            log.info('IPC Handler', `Audio buffer saved to temporary file: ${tempFilePath}`);
            
            const transcription = await speechClient.transcribeAudio(tempFilePath);
            if (transcription === null) {
                return {
                    success: false,
                    enabled: false,
                    message: "STT is currently disabled in configuration."
                };
            }

            log.info('IPC Handler', `Transcription received: ${transcription}`);
            return {
                success: true,
                enabled: true,
                text: transcription
            };
        } catch (error) {
            log.alert('Error transcribing audio:', error.message || error);
            return {
                success: false,
                enabled: true,
                error: error.message || "Error transcribing audio."
            };
        } finally {
            if (await fs.pathExists(tempFilePath)) {
                try {
                    await fs.remove(tempFilePath);
                    log.info('IPC Handler', `Cleaned up temporary audio file: ${tempFilePath}`);
                } catch (cleanupErr) {
                    log.warn(`Failed to clean up temporary audio file: ${tempFilePath}`, cleanupErr.message);
                }
            }
        }
    });
}

module.exports = {
    registerSpeechIpc
};