const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');
const log = require('../logger.js');

const DATA_PATH = path.join(__dirname, '../../../data');
const HISTORY_SESSION_PATH = path.join(DATA_PATH, 'historys');
const HISTORY_MEDIA_PATH = path.join(HISTORY_SESSION_PATH, 'media');

/**
 * Tạo mã SHA-256 bất đồng bộ bằng luồng streaming (Non-blocking File Stream Hashing)
 */
function getFileHashAsync(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', data => hash.update(data));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', err => reject(err));
    });
}

async function saveMediaAttachments(sessionId, attachments) {
    if (!attachments || attachments.length === 0) return [];

    const savedAttachments = [];
    await fs.ensureDir(HISTORY_MEDIA_PATH);

    for (let i = 0; i < attachments.length; i++) {
        const att = attachments[i];
        
        // Nếu đã xử lý và lưu rồi, giữ nguyên cấu trúc
        if (att.hash && !att.data && !att.text && !att.frames) {
            savedAttachments.push(att);
            continue;
        }

        let hash = att.hash || null;
        let finalData = att.data;
        let finalText = att.text;
        let finalFrames = att.frames || null;

        const isBinary = att.type === 'image' || att.type === 'video';

        // 1. Trường hợp có đường dẫn tệp thực tế trên máy tính
        if (att.path && await fs.pathExists(att.path)) {
            try {
                hash = await getFileHashAsync(att.path);

                const ext = path.extname(att.path).toLowerCase();
                const localCopyPath = path.join(HISTORY_MEDIA_PATH, `${hash}${ext}`);

                if (!await fs.pathExists(localCopyPath)) {
                    await fs.copy(att.path, localCopyPath);
                    log.info(`[File Manager] Saved local media copy: ${localCopyPath}`);
                }

                if (isBinary) {
                    if (att.type === 'video' && finalFrames) {
                        finalData = undefined;
                    } else if (!finalData && att.type === 'image') {
                        const buffer = await fs.readFile(att.path);
                        finalData = buffer.toString('base64');
                    }
                } else {
                    finalText = await fs.readFile(att.path, 'utf8');
                }
            } catch (readErr) {
                log.alert(`[File Manager] Lỗi xử lý tệp tin đính kèm từ path: ${att.path}`, readErr);
            }
        } 
        // 2. Trường hợp nạp từ bộ nhớ thô (Base64 gửi từ client)
        else if (att.data || att.text || finalFrames) {
            const content = att.data || att.text || '';
            const buffer = isBinary 
                ? (finalFrames ? Buffer.from(finalFrames[0].base64, 'base64') : Buffer.from(content, 'base64')) 
                : Buffer.from(content, 'utf8');
            
            hash = crypto.createHash('sha256').update(buffer).digest('hex');

            const ext = isBinary ? (att.type === 'video' ? '.mp4' : '.jpg') : '.txt';
            const localCopyPath = path.join(HISTORY_MEDIA_PATH, `${hash}${ext}`);

            if (!await fs.pathExists(localCopyPath) && !finalFrames) {
                await fs.writeFile(localCopyPath, buffer);
                log.info(`[File Manager] Saved local media copy from memory stream: ${localCopyPath}`);
            }
        }

        savedAttachments.push({
            type: att.type,
            name: att.name,
            mimeType: att.mimeType,
            hash: hash,
            data: finalData,
            text: finalText,
            frames: finalFrames,
            cloudUrl: null,
            path: att.path
        });
    }
    return savedAttachments;
}

async function loadMediaAttachments(attachments) {
    return attachments;
}

/**
 * Loại bỏ các trường dữ liệu Base64, frames thô cồng kềnh trước khi lưu tệp JSON lịch sử
 */
function stripAttachmentData(sessionData) {
    if (!sessionData) return sessionData;
    
    const copy = { ...sessionData };
    if (Array.isArray(sessionData.turns)) {
        copy.turns = sessionData.turns.map(turn => {
            if (!turn.attachments || !Array.isArray(turn.attachments)) {
                return turn;
            }
            
            let needsStripping = false;
            for (const att of turn.attachments) {
                if (att && att.hash && (att.type === 'image' || att.type === 'video') && (att.data !== undefined || att.frames !== undefined || att.text !== undefined)) {
                    needsStripping = true;
                    break;
                }
            }
            
            if (!needsStripping) {
                return turn;
            }

            const newAttachments = turn.attachments.map(att => {
                if (att && att.hash && (att.type === 'image' || att.type === 'video')) {
                    const { data, frames, text, ...restAtt } = att;
                    return restAtt;
                }
                return att;
            });

            return {
                ...turn,
                attachments: newAttachments
            };
        });
    }
    return copy;
}

module.exports = {
    HISTORY_MEDIA_PATH,
    getFileHashAsync,
    saveMediaAttachments,
    loadMediaAttachments,
    stripAttachmentData
};