const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs-extra');
const log = require('../../../../utils/core/logger.js');
const speechClient = require('../../../speech/speechClient.js');
const fileManager = require('../../../../utils/core/fileMng.js');
const { TEMP_PATH } = require('../../../../utils/config/pythonConfig.js');

function registerSpeechIpc() {
    ipcMain.handle('synthesize-speech', async (event, segment) => {
        log.debug(`IPC invoke 'synthesize-speech': ${JSON.stringify(segment)}`);
        const liveConfig = await fileManager.readConfig();
        if (liveConfig?.tts?.enabled === false) {
            log.info("TTS skipped - currently disabled in configuration.");
            return null;
        }

        if (!segment || !segment.message || segment.message.trim() === '') {
            log.warn('Text is empty or undefined.');
            return null;
        }

        let audioPath = null;
        try {
            audioPath = await speechClient.synthesizeSpeech(segment);
            if (!audioPath) return null;

            const audioBuffer = await fs.readFile(audioPath);
            return `data:audio/wav;base64,${audioBuffer.toString('base64')}`;
        } catch (error) {
            log.alert('Error synthesizing speech:', error);
            return null;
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
        const liveConfig = await fileManager.readConfig();
        if (liveConfig?.stt?.enabled === false) {
            log.warn("STT skipped - currently disabled in configuration.");
            return 'STT is currently disabled.';
        }

        await fs.ensureDir(TEMP_PATH);
        const tempFilePath = path.join(TEMP_PATH, `temp_rec_${Date.now()}.webm`);
        try {
            const buffer = Buffer.from(audioBuffer);
            await fs.writeFile(tempFilePath, buffer);
            log.info('IPC Handler', `Audio buffer saved to temporary file: ${tempFilePath}`);
            
            const transcription = await speechClient.transcribeAudio(tempFilePath);
            log.info('IPC Handler', `Transcription received: ${transcription}`);
            return transcription;

        } catch (error) {
            log.alert('Error transcribing audio:', error);
            return 'Error transcribing audio.';
        } finally {
            if (await fs.pathExists(tempFilePath)) {
                await fs.remove(tempFilePath);
                log.info('IPC Handler', `Cleaned up temporary audio file: ${tempFilePath}`);
            }
        }
    });
}

module.exports = {
    registerSpeechIpc
};