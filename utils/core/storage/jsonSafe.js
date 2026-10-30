const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');
const log = require('../logger.js');

const sanitizeFileName = (name) => name.replace(/[^a-zA-Z0-9.-]/g, '_');

function formatDate(dateInput) {
    const date = dateInput ? new Date(dateInput) : new Date();
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
}

async function readJsonSafely(filePath, defaultValue = null) {
    log.debug(`readJsonSafely reading from: ${filePath}`);
    try {
        if (await fs.pathExists(filePath)) {
            return await fs.readJson(filePath);
        }
        return defaultValue;
    } catch (error) {
        log.alert(`Error reading JSON file at ${filePath}`, error);
        return defaultValue;
    }
}

/**
 * Ghi tệp JSON an toàn sử dụng cơ chế ghi nguyên tử (Atomic Write via temp file)
 * Đảm bảo file không bao giờ bị hỏng (corrupted) kể cả khi ứng dụng bị force kill
 */
async function writeJsonSafely(filePath, data) {
    log.debug(`writeJsonSafely writing atomically to: ${filePath}`);
    const dir = path.dirname(filePath);
    const tempFile = path.join(dir, `.${path.basename(filePath)}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`);
    try {
        await fs.ensureDir(dir);
        await fs.outputJson(tempFile, data, { spaces: 2 });
        await fs.move(tempFile, filePath, { overwrite: true });
        return { success: true };
    } catch (error) {
        log.alert(`Error writing JSON file atomically at ${filePath}`, error);
        try {
            if (await fs.pathExists(tempFile)) {
                await fs.remove(tempFile);
            }
        } catch (cleanupErr) {}
        return { success: false, error: error.message };
    }
}

module.exports = {
    sanitizeFileName,
    formatDate,
    readJsonSafely,
    writeJsonSafely
};