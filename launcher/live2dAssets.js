const https = require('https');
const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('../utils/config/pythonConfig');

function downloadFile(url, destPath) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(destPath);
        https.get(url, (response) => {
            if (response.statusCode === 301 || response.statusCode === 302) {
                downloadFile(response.headers.location, destPath).then(resolve).catch(reject);
                return;
            }

            if (response.statusCode !== 200) {
                reject(new Error(`Tải file thất bại. Mã trạng thái: ${response.statusCode}`));
                return;
            }

            response.pipe(file);
            file.on('finish', () => {
                file.close();
                resolve();
            });
        }).on('error', (err) => {
            fs.unlink(destPath, () => {});
            reject(err);
        });
    });
}

async function verifyLive2dLibs() {
    const libs = [
        {
            filename: 'pixi.min.js',
            url: 'https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js'
        },
        {
            filename: 'live2d.min.js',
            url: 'https://cdn.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js'
        },
        {
            filename: 'live2dcubismcore.min.js',
            url: 'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js'
        },
        {
            filename: 'index.min.js',
            url: 'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0-beta.2/dist/index.min.js'
        },
        {
            filename: 'unsafe-eval.min.js',
            url: 'https://cdn.jsdelivr.net/npm/@pixi/unsafe-eval@7/dist/unsafe-eval.min.js'
        }
    ];

    try {
        const libDir = path.join(ROOT_DIR, 'ui', 'lib');
        if (!fs.existsSync(libDir)) {
            fs.mkdirSync(libDir, { recursive: true });
        }
        console.log('[Live2D] Đang kiểm tra các thư viện tĩnh tại ui/lib/...');

        for (const lib of libs) {
            const destPath = path.join(libDir, lib.filename);
            const exists = fs.existsSync(destPath);

            if (!exists) {
                console.log(`[Live2D] Thiếu file "${lib.filename}". Đang tự động tải về...`);
                try {
                    await downloadFile(lib.url, destPath);
                    console.log(`[Live2D] Tải thành công: ${lib.filename}`);
                } catch (downloadErr) {
                    console.error(`[Live2D] Thất bại khi tải ${lib.filename}:`, downloadErr.message);
                }
            }
        }
        console.log('[Live2D] Hoàn thành kiểm tra thư viện Live2D.');
    } catch (err) {
        console.error('[Live2D] Gặp lỗi trong tiến trình khởi tạo thư mục:', err);
    }
}

module.exports = { downloadFile, verifyLive2dLibs };