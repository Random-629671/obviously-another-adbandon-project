/**
 * utils/mediaUploader.js
 * Tiện ích tải tệp tin đa phương tiện lên Cloud cá nhân tự quản lý (Dropbox / Google Drive)
 * Áp dụng cơ chế so khớp mã SHA-256 để chống trùng lặp dữ liệu tải lên.
 */

const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');
const log = require('./logger');

const CACHE_FILE = path.join(__dirname, '../data/media_cache.json');

// Tính toán mã băm SHA-256 từ Buffer dữ liệu
function getHash(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

// Đọc bộ nhớ đệm băm
async function loadCache() {
    try {
        if (await fs.pathExists(CACHE_FILE)) {
            return await fs.readJson(CACHE_FILE);
        }
    } catch (e) {
        log.warn("[Media Uploader] Khởi tạo cache trống do chưa tìm thấy tệp hoặc lỗi đọc.");
    }
    return {};
}

// Lưu bộ nhớ đệm băm tuần tự để tránh tranh chấp ghi
let cacheWritePromise = Promise.resolve();
async function saveCache(cache) {
    cacheWritePromise = cacheWritePromise.then(async () => {
        const tempFile = CACHE_FILE + '.tmp';
        try {
            await fs.outputJson(tempFile, cache, { spaces: 2 });
            await fs.rename(tempFile, CACHE_FILE);
        } catch (e) {
            log.alert("[Media Uploader] Không thể ghi cache file.", e);
            try { if (await fs.pathExists(tempFile)) await fs.remove(tempFile); } catch (rmErr) {}
        }
    });
    return cacheWritePromise;
}

// Lưu cấu hình config.json tuần tự để tránh tranh chấp ghi
let configWritePromise = Promise.resolve();
async function safeSaveConfig(configPath, config) {
    configWritePromise = configWritePromise.then(async () => {
        const tempFile = configPath + '.tmp';
        try {
            await fs.outputJson(tempFile, config, { spaces: 2 });
            await fs.rename(tempFile, configPath);
        } catch (saveErr) {
            log.warn(`[Media Uploader] Lỗi khi lưu Access Token mới vào config.json: ${saveErr.message}`);
            try { if (await fs.pathExists(tempFile)) await fs.remove(tempFile); } catch (rmErr) {}
        }
    });
    return configWritePromise;
}

// Mã hóa dạng base64url thủ công tương thích mọi phiên bản Node.js
function base64urlEncode(str) {
    return Buffer.from(str).toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

// Tạo JWT để xác thực Google Service Account
function generateGoogleJWT(clientEmail, privateKey) {
    const header = {
        alg: "RS256",
        typ: "JWT"
    };
    const now = Math.floor(Date.now() / 1000);
    const claims = {
        iss: clientEmail,
        scope: "https://www.googleapis.com/auth/drive",
        aud: "https://oauth2.googleapis.com/token",
        exp: now + 3600,
        iat: now
    };

    const base64Header = base64urlEncode(JSON.stringify(header));
    const base64Claims = base64urlEncode(JSON.stringify(claims));

    const formattedKey = privateKey.replace(/\\n/g, '\n');

    const sign = crypto.createSign('RSA-SHA256');
    sign.update(`${base64Header}.${base64Claims}`);
    const signature = sign.sign(formattedKey, 'base64url');

    return `${base64Header}.${base64Claims}.${signature}`;
}

// Lấy Access Token từ Google OAuth
async function getGoogleAccessToken(clientEmail, privateKey) {
    const jwt = generateGoogleJWT(clientEmail, privateKey);
    const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion: jwt
        })
    });
    if (!res.ok) {
        throw new Error(`Google OAuth thất bại: ${await res.text()}`);
    }
    const data = await res.json();
    return data.access_token;
}

// Thực hiện upload tệp lên Google Drive
async function uploadToGoogleDrive(buffer, filename, mimeType, gdriveConfig) {
    const serviceAccount = gdriveConfig.serviceAccountKey;
    if (!serviceAccount || !serviceAccount.client_email || !serviceAccount.private_key) {
        throw new Error("Cấu hình Google Drive Service Account thiếu thông tin (client_email hoặc private_key).");
    }

    log.info("[Media Uploader] Đang xác thực với tài khoản dịch vụ Google Drive...");
    const accessToken = await getGoogleAccessToken(serviceAccount.client_email, serviceAccount.private_key);

    const folderId = gdriveConfig.folderId || null;
    const boundary = "companion_boundary_" + Date.now();
    const metadata = { name: filename };
    if (folderId) {
        metadata.parents = [folderId];
    }

    const metadataPart = Buffer.from(
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        JSON.stringify(metadata) + `\r\n`
    );
    const mediaHeaderPart = Buffer.from(
        `--${boundary}\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`
    );
    const mediaFooterPart = Buffer.from(`\r\n--${boundary}--\r\n`);

    const bodyBuffer = Buffer.concat([
        metadataPart,
        mediaHeaderPart,
        buffer,
        mediaFooterPart
    ]);

    log.info(`[Media Uploader] Đang tải tệp tin '${filename}' lên Google Drive...`);
    const uploadRes = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": `multipart/related; boundary=${boundary}`
        },
        body: bodyBuffer
    });

    if (!uploadRes.ok) {
        throw new Error(`Google Drive Upload thất bại: ${await uploadRes.text()}`);
    }

    const fileData = await uploadRes.json();
    const fileId = fileData.id;
    log.info(`[Media Uploader] Upload Google Drive thành công! File ID: ${fileId}`);

    log.info("[Media Uploader] Cập nhật quyền tệp tin Google Drive thành công khai (anyone with link can read)...");
    const permRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            role: "reader",
            type: "anyone"
        })
    });

    if (!permRes.ok) {
        log.warn(`[Media Uploader] Không thể cập nhật quyền công khai cho tệp tin: ${await permRes.text()}`);
    }

    // Trả về liên kết tải trực tiếp tương thích tốt nhất với API Multimodal
    return `https://drive.google.com/uc?export=download&id=${fileId}`;
}

// Làm mới Access Token của Dropbox bằng Refresh Token
async function refreshDropboxToken(dropboxConfig, configPath, config) {
    const { clientId, clientSecret, refreshToken } = dropboxConfig;
    if (!clientId || !clientSecret || !refreshToken) {
        throw new Error("Thiếu thông tin refresh token của Dropbox (clientId, clientSecret, hoặc refreshToken). Không thể làm mới token.");
    }

    log.info("[Media Uploader] Đang làm mới Access Token của Dropbox...");
    const res = await fetch("https://api.dropbox.com/oauth2/token", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: refreshToken,
            client_id: clientId,
            client_secret: clientSecret
        })
    });

    if (!res.ok) {
        throw new Error(`Làm mới token Dropbox thất bại: ${await res.text()}`);
    }

    const data = await res.json();
    const newAccessToken = data.access_token;
    if (!newAccessToken) {
        throw new Error("Không nhận được access token từ Dropbox sau khi refresh.");
    }

    log.info("[Media Uploader] Access Token của Dropbox đã được làm mới thành công.");
    
    // Cập nhật cấu hình trong bộ nhớ
    dropboxConfig.accessToken = newAccessToken;
    
    // Ghi lại cấu hình mới vào config.json tuần tự và an toàn để lưu trữ lâu dài
    try {
        config.mediaUploader.dropbox.accessToken = newAccessToken;
        await safeSaveConfig(configPath, config);
        log.info("[Media Uploader] Access Token mới đã được cập nhật thành công vào config.json.");
    } catch (saveErr) {
        log.warn(`[Media Uploader] Lỗi khi lưu Access Token mới vào config.json: ${saveErr.message}`);
    }

    return newAccessToken;
}

// Thực hiện upload tệp lên Dropbox
async function uploadToDropbox(buffer, filename, mimeType, dropboxConfig, configPath = null, config = null) {
    let accessToken = dropboxConfig.accessToken;
    if (!accessToken) {
        throw new Error("Cấu hình Dropbox thiếu thông tin accessToken.");
    }

    const cleanFilename = filename.replace(/[^a-zA-Z0-9.-]/g, '_');
    const dropboxPath = `/companion_media/${Date.now()}_${cleanFilename}`;

    log.info(`[Media Uploader] Đang tải tệp tin '${filename}' lên Dropbox tại đường dẫn: ${dropboxPath}...`);
    
    let attempt = 0;
    while (attempt < 2) {
        attempt++;
        const uploadRes = await fetch("https://content.dropboxapi.com/2/files/upload", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${accessToken}`,
                "Dropbox-API-Arg": JSON.stringify({
                    path: dropboxPath,
                    mode: "add",
                    autorename: true,
                    mute: false,
                    strict_conflict: false
                }),
                "Content-Type": "application/octet-stream"
            },
            body: buffer
        });

        if (!uploadRes.ok) {
            const errText = await uploadRes.text();
            let parsedErr = {};
            try {
                parsedErr = JSON.parse(errText);
            } catch (e) {}

            const isExpired = parsedErr.error_summary && parsedErr.error_summary.includes("expired_access_token");
            if (isExpired && attempt === 1 && dropboxConfig.refreshToken && configPath && config) {
                log.warn("[Media Uploader] Access Token của Dropbox đã hết hạn. Bắt đầu kích hoạt tiến trình làm mới token...");
                try {
                    accessToken = await refreshDropboxToken(dropboxConfig, configPath, config);
                    // Tiếp tục vòng lặp để thực hiện lại request upload với token mới
                    continue;
                } catch (refreshErr) {
                    log.alert("[Media Uploader] Tiến trình làm mới token của Dropbox thất bại.", refreshErr);
                    throw new Error(`Tải tệp lên Dropbox thất bại do token hết hạn và không thể tự động làm mới: ${refreshErr.message}`);
                }
            }
            throw new Error(`Dropbox upload thất bại: ${errText}`);
        }

        const uploadData = await uploadRes.json();
        const actualPath = uploadData.path_display || dropboxPath;
        log.info(`[Media Uploader] Đã lưu tệp tin thành công trên Dropbox: ${actualPath}`);

        log.info("[Media Uploader] Đang thiết lập chia sẻ liên kết Dropbox...");
        const shareRes = await fetch("https://api.dropboxapi.com/2/sharing/create_shared_link_with_settings", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${accessToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                path: actualPath
            })
        });

        let sharedUrl = null;
        if (shareRes.status === 409) {
            const errData = await shareRes.status === 409 ? await shareRes.json() : {};
            const isAlreadyExists = errData.error_summary && errData.error_summary.includes("shared_link_already_exists");
            if (isAlreadyExists) {
                log.info("[Media Uploader] Liên kết chia sẻ của tệp tin đã tồn tại, tiến hành truy xuất lại...");
                const listRes = await fetch("https://api.dropboxapi.com/2/sharing/list_shared_links", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${accessToken}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        path: actualPath,
                        direct_only: true
                    })
                });
                if (listRes.ok) {
                    const listData = await listRes.json();
                    if (listData.links && listData.links.length > 0) {
                        sharedUrl = listData.links[0].url;
                    }
                }
            }
        } else if (shareRes.ok) {
            const shareData = await shareRes.json();
            sharedUrl = shareData.url;
        }

        if (!sharedUrl) {
            throw new Error(`Không thể khởi tạo liên kết chia sẻ trên Dropbox tại đường dẫn: ${actualPath}`);
        }

        // Chuyển đổi liên kết giao diện Dropbox thành Direct Link tải trực tiếp đồng thời loại bỏ phần ?dl=0 ở đuôi
        let directUrl = sharedUrl.replace('www.dropbox.com', 'dl.dropboxusercontent.com');
        directUrl = directUrl.replace('dl=0', 'raw=1');
        log.info(`[Media Uploader] Khởi tạo direct link thành công: ${directUrl}`);
        return directUrl;
    }
}

// Tiến hành băm file, kiểm tra cache và thực hiện upload nếu tệp chưa từng tồn tại
async function uploadIfNeeded(buffer, filename, mimeType) {
    try {
        const configPath = path.join(__dirname, '../config.json');
        if (!await fs.pathExists(configPath)) {
            log.warn("[Media Uploader] Không tìm thấy tệp config.json, bỏ qua tải lên Cloud.");
            return null;
        }

        const config = await fs.readJson(configPath);
        const uploaderConfig = config.mediaUploader;
        if (!uploaderConfig || !uploaderConfig.enabled) {
            log.info("[Media Uploader] Cơ chế upload Cloud đang tắt hoặc chưa được cấu hình.");
            return null;
        }

        const hash = getHash(buffer);
        const cache = await loadCache();

        if (cache[hash]) {
            log.info(`[Media Uploader] Đã tìm thấy tệp trùng khớp trong Cache (Hash: ${hash}). Tái sử dụng URL.`);
            return cache[hash];
        }

        log.info(`[Media Uploader] Không tìm thấy dữ liệu cũ trong Cache (Hash: ${hash}). Bắt đầu tải lên...`);
        let url = null;
        const provider = uploaderConfig.provider;

        if (provider === "dropbox") {
            url = await uploadToDropbox(buffer, filename, mimeType, uploaderConfig.dropbox || {}, configPath, config);
        } else if (provider === "googleDrive") {
            url = await uploadToGoogleDrive(buffer, filename, mimeType, uploaderConfig.googleDrive || {});
        } else {
            throw new Error(`Chưa hỗ trợ nhà cung cấp Cloud lưu trữ: ${provider}`);
        }

        if (url) {
            cache[hash] = url;
            await saveCache(cache);
            log.info(`[Media Uploader] Đã đồng bộ thành công cặp khóa băm lên cache [${hash} -> ${url}]`);
        }
        return url;
    } catch (e) {
        log.alert("[Media Uploader] Gặp lỗi nghiêm trọng trong quá trình tải lên đám mây.", e);
        // Trả về null để hệ thống tự động fallback sử dụng Base64, tránh làm crash ứng dụng khi mạng lỗi
        return null;
    }
}

module.exports = {
    uploadIfNeeded
};