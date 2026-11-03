import { chatState } from './chatState.js';
import { UIElements } from '../uiMng.js';
import { appContext, getString } from '../../appContext.js';

function getFilePath(file) {
    if (!file) return undefined;
    if (window.electronAPI && typeof window.electronAPI.getPathForFile === 'function') {
        const p = window.electronAPI.getPathForFile(file);
        if (p) return p;
    }
    return file.path || undefined;
}

/**
 * Nén hình ảnh về định dạng JPEG, giới hạn độ phân giải FullHD và kiểm soát chất lượng nén.
 */
async function optimizeImage(file, maxWidth = 1920, maxHeight = 1080, quality = 0.8) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }
                if (height > maxHeight) {
                    width = Math.round((height * maxHeight) / height);
                    height = maxHeight;
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                const base64Data = canvas.toDataURL('image/jpeg', quality);
                resolve({
                    base64: base64Data.split(',')[1],
                    mimeType: 'image/jpeg',
                    width,
                    height
                });
            };
            img.onerror = (err) => reject(new Error("Lỗi tải hình ảnh để tối ưu: " + err.message));
            img.src = e.target.result;
        };
        reader.onerror = (err) => reject(new Error("Lỗi đọc file hình ảnh: " + err.message));
        reader.readAsDataURL(file);
    });
}

/**
 * Phân tích Video bằng thẻ HTML5 Video và trích xuất chuỗi hình ảnh phân đoạn ở tần suất thấp (1 FPS).
 */
async function optimizeVideoToFrames(file, targetFPS = 1, maxFrames = 10, maxRes = 640) {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.src = URL.createObjectURL(file);
        video.muted = true;
        video.playsInline = true;

        video.onloadedmetadata = async () => {
            const duration = video.duration;
            const interval = 1 / targetFPS;
            const timestampQueue = [];
            
            for (let t = 0; t < duration; t += interval) {
                if (timestampQueue.length >= maxFrames) break;
                timestampQueue.push(t);
            }

            const extractedFrames = [];
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');

            for (const time of timestampQueue) {
                await new Promise((resSeek) => {
                    video.currentTime = time;
                    video.onseeked = () => {
                        let width = video.videoWidth;
                        let height = video.videoHeight;

                        if (width > maxRes) {
                            height = Math.round((height * maxRes) / width);
                            width = maxRes;
                        }

                        canvas.width = width;
                        canvas.height = height;
                        ctx.drawImage(video, 0, 0, width, height);

                        const base64Data = canvas.toDataURL('image/jpeg', 0.7);
                        extractedFrames.push(base64Data.split(',')[1]);
                        resSeek();
                    };
                });
            }

            URL.revokeObjectURL(video.src);
            resolve({
                frames: extractedFrames,
                totalFrames: extractedFrames.length,
                duration: duration.toFixed(1)
            });
        };

        video.onerror = () => {
            URL.revokeObjectURL(video.src);
            resolve(null);
        };
    });
}

export function updateAttachmentPreview() {
    const previewContainer = document.getElementById('media-preview-container');
    if (!previewContainer) return;

    previewContainer.innerHTML = '';
    if (chatState.attachedFiles.length === 0) {
        previewContainer.style.display = 'none';
        return;
    }

    previewContainer.style.display = 'flex';
    const tmplChip = document.getElementById('tmpl-preview-chip');

    chatState.attachedFiles.forEach((file, index) => {
        const clone = tmplChip.content.cloneNode(true);
        const chip = clone.querySelector('.preview-chip');

        if (file.type === 'image') {
            const img = document.createElement('img');
            img.src = file.previewUrl; 
            chip.insertBefore(img, chip.firstChild);
        } else if (file.type === 'video') { 
            const video = document.createElement('video');
            video.src = file.previewUrl; 
            video.muted = true;
            video.playsInline = true;
            chip.insertBefore(video, chip.firstChild);
        } else {
            const label = document.createElement('div');
            label.className = 'file-label';
            label.textContent = `📄 ${file.name}`;
            chip.insertBefore(label, chip.firstChild);
        }

        const closeBtn = chip.querySelector('.remove-chip-btn');
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (file.previewUrl) URL.revokeObjectURL(file.previewUrl);
            chatState.attachedFiles.splice(index, 1);
            updateAttachmentPreview();
        });

        previewContainer.appendChild(clone);
    });
}

export async function handleFileAttachment(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    const constants = appContext.getProjectConstants();
    const imageExtensions = constants.extensions?.image || ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "tiff"];
    const videoExtensions = constants.extensions?.video || ["mp4", "mov", "avi", "mkv", "webm", "ogg", "wmv", "flv", "3gp"];
    const textExtensions = constants.extensions?.text || ["js", "json", "css", "py", "md", "txt", "html", "cpp", "c", "sh", "bat", "ts", "jsx", "tsx", "ini", "cfg", "conf", "yaml", "yml"];

    const isImage = file.type.startsWith('image/') || imageExtensions.includes(ext);
    const isVideo = file.type.startsWith('video/') || videoExtensions.includes(ext);
    const isText = file.type.startsWith('text/') || textExtensions.includes(ext);

    const filePath = getFilePath(file);

    let mimeType = file.type;
    if (!mimeType) {
        if (isImage) mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
        else if (isVideo) mimeType = `video/${ext}`;
        else if (isText) mimeType = 'text/plain';
    }

    const originalInputPlaceholder = UIElements.chatInput.placeholder;
    UIElements.chatInput.placeholder = "⚡ Đang tối ưu hóa phương tiện cục bộ...";

    try {
        if (isImage) {
            const optimized = await optimizeImage(file);
            chatState.attachedFiles.push({
                type: 'image',
                name: file.name,
                mimeType: optimized.mimeType,
                path: filePath || null, 
                data: optimized.base64,
                previewUrl: URL.createObjectURL(file),
                frames: null
            });
        } else if (isVideo) {
            const optimized = await optimizeVideoToFrames(file, 1, 10, 640);
            if (optimized) {
                chatState.attachedFiles.push({
                    type: 'video',
                    name: file.name,
                    mimeType: mimeType || 'video/mp4',
                    path: filePath || null,
                    frames: optimized.frames,
                    data: optimized.frames[0] || null,
                    previewUrl: URL.createObjectURL(file)
                });
            }
        } else if (isText) {
            const textContent = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = (e) => resolve(e.target.result);
                reader.onerror = (e) => reject(new Error("Lỗi đọc file văn bản: " + e.message));
                reader.readAsText(file);
            });
            chatState.attachedFiles.push({
                type: 'text',
                name: file.name,
                mimeType: 'text/plain',
                path: filePath || null,
                data: typeof textContent === 'string' ? textContent : null,
                previewUrl: null,
                frames: null
            });
        } else {
            alert(getString('unsupportedFile', file.name));
        }
    } catch (err) {
        console.error("Tối ưu hóa tệp đính kèm thất bại, fallback dùng file gốc:", err);
        chatState.attachedFiles.push({
            type: isImage ? 'image' : (isVideo ? 'video' : 'text'),
            name: file.name,
            mimeType: mimeType || (isImage ? 'image/jpeg' : (isVideo ? 'video/mp4' : 'text/plain')),
            path: filePath || null,
            data: null,
            previewUrl: isText ? null : URL.createObjectURL(file),
            frames: null
        });
    } finally {
        UIElements.chatInput.placeholder = originalInputPlaceholder;
        updateAttachmentPreview();
    }
}

export function initDragAndDrop() {
    const dropZone = document.querySelector('.main-content');
    if (!dropZone) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });

    dropZone.addEventListener('dragover', () => dropZone.classList.add('drag-over-active'), false);
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over-active'), false);

    dropZone.addEventListener('drop', async (e) => {
        dropZone.classList.remove('drag-over-active');
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            for (let i = 0; i < files.length; i++) {
                await handleFileAttachment(files[i]);
            }
        }
    }, false);
}
