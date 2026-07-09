// File: renderer/chatHandler.js

import { UIElements, addChatMessage, addDateSeparator, markdownToHTML, addCopyButtons } from './uiMng.js';
import { initHistory } from './historyHandler.js';

let wrappingbubble = null;
let streamingBubble = null;
const typeSpeed = 16;
let currentAudio = null;
let isRecording = false;
let attachedFiles = [];
let responseQueue = [];
let isProcessingQueue = false;
let lastStreamUpdate = 0;
let streamUpdateTimeout = null;

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function updateTokenEstimate() {
    const tokens = await window.electronAPI.getActiveSessionTokenCount();
    const tokenCounter = document.getElementById('token-count');
    if (tokenCounter) tokenCounter.textContent = `${tokens} tokens`;
}

async function handleSend() {
    const message = UIElements.chatInput.value.trim();
    
    if (message || attachedFiles.length > 0) {
        wrappingbubble = null;
        streamingBubble = null;

        const attachmentsForPayload = attachedFiles.map(file => {
            if (file.type === 'image') {
                return {
                    type: 'image',
                    name: file.name, // Đảm bảo truyền tên file để backend không bị fallback thành 'unnamed'
                    mimeType: file.mimeType,
                    data: file.data
                };
            } else if (file.type === 'video') {
                return {
                    type: 'video',
                    name: file.name, // Truyền tên file video
                    mimeType: file.mimeType,
                    data: file.data
                };
            } else {
                return {
                    type: 'text',
                    name: file.name,
                    data: file.text 
                };
            }
        });

        addChatMessage('user', message, null, "", null, attachmentsForPayload);

        let payload = {
            message: message,
            attachments: attachmentsForPayload
        };

        window.electronAPI.sendMessage(payload);
        
        attachedFiles = [];
        updateAttachmentPreview();
        
        UIElements.chatInput.value = '';
        UIElements.chatInput.style.height = 'auto';

        UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
        updateTokenEstimate();
    }
}

function updateAttachmentPreview() {
    const previewContainer = document.getElementById('media-preview-container');
    if (!previewContainer) return;

    previewContainer.innerHTML = '';
    if (attachedFiles.length === 0) {
        previewContainer.style.display = 'none';
        return;
    }

    previewContainer.style.display = 'flex';
    attachedFiles.forEach((file, index) => {
        const chip = document.createElement('div');
        chip.className = 'preview-chip';

        if (file.type === 'image') {
            const img = document.createElement('img');
            img.src = `data:${file.mimeType};base64,${file.data}`;
            chip.appendChild(img);
        } else if (file.type === 'video') { // Render thẻ video tắt tiếng để làm ảnh xem trước
            const video = document.createElement('video');
            video.src = `data:${file.mimeType};base64,${file.data}`;
            video.muted = true;
            video.playsInline = true;
            video.autoplay = false;
            chip.appendChild(video);
        } else {
            const label = document.createElement('div');
            label.className = 'file-label';
            label.textContent = `📄 ${file.name}`;
            chip.appendChild(label);
        }

        const closeBtn = document.createElement('button');
        closeBtn.className = 'remove-chip-btn';
        closeBtn.innerHTML = '×';
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            attachedFiles.splice(index, 1);
            updateAttachmentPreview();
        });

        chip.appendChild(closeBtn);
        previewContainer.appendChild(chip);
    });
}

async function handleFileAttachment(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    
    // Kiểm tra thủ công các phần mở rộng phổ biến để phòng tránh MIME type bị rỗng từ OS
    const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'tiff'];
    const videoExtensions = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'ogg', 'wmv', 'flv', '3gp'];
    const textExtensions = ['js', 'json', 'css', 'py', 'md', 'txt', 'html', 'cpp', 'c', 'sh', 'bat', 'ts', 'jsx', 'tsx', 'ini', 'cfg', 'conf', 'yaml', 'yml'];

    const isImage = file.type.startsWith('image/') || imageExtensions.includes(ext);
    const isVideo = file.type.startsWith('video/') || videoExtensions.includes(ext);
    const isText = file.type.startsWith('text/') || textExtensions.includes(ext);

    // Xác định MIME type tương ứng
    let mimeType = file.type;
    if (!mimeType) {
        if (isImage) {
            mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
        } else if (isVideo) {
            mimeType = ext === 'mov' ? 'video/quicktime' : `video/${ext}`;
        } else if (isText) {
            mimeType = 'text/plain';
        }
    }

    if (isImage) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                attachedFiles.push({
                    type: 'image',
                    name: file.name,
                    mimeType: mimeType || 'image/jpeg',
                    data: reader.result.split(',')[1]
                });
                resolve();
            };
            reader.readAsDataURL(file);
        });
    } else if (isVideo) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                attachedFiles.push({
                    type: 'video',
                    name: file.name,
                    mimeType: mimeType || 'video/mp4',
                    data: reader.result.split(',')[1]
                });
                resolve();
            };
            reader.readAsDataURL(file);
        });
    } else if (isText) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                attachedFiles.push({
                    type: 'text',
                    name: file.name,
                    text: reader.result
                });
                resolve();
            };
            reader.readAsText(file);
        });
    } else {
        alert(`Unsupported file type: ${file.name}. Only images, videos, and standard text files are supported.`);
    }
}

function initDragAndDrop() {
    const dropZone = document.querySelector('.main-content');
    if (!dropZone) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });

    dropZone.addEventListener('dragover', () => {
        dropZone.classList.add('drag-over-active');
    }, false);

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over-active');
    }, false);

    dropZone.addEventListener('drop', async (e) => {
        dropZone.classList.remove('drag-over-active');
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            for (let i = 0; i < files.length; i++) {
                await handleFileAttachment(files[i]);
            }
            updateAttachmentPreview();
        }
    }, false);
}

// Hoạt họa gõ chữ tối ưu: chạy theo cụm từ thay vì ký tự đơn để ngăn ngừa quá tải render DOM
function typeMessage(text, isFirstSegment) {
    const expectedSessionId = window.currentTypeSessionId; // Lưu vết token của phiên gõ hiện thời
    return new Promise(resolve => {
        const activeMsgText = wrappingbubble.querySelector('.message-text');
        
        if (isFirstSegment) {
            wrappingbubble._accumulatedText = "";
            
            const thoughtContainer = wrappingbubble.querySelector('.thought-container');
            if (thoughtContainer && !thoughtContainer.classList.contains('collapsed')) {
                thoughtContainer.classList.add('collapsed');
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
                    addCopyButtons(thoughtContent);
                }
            }
        }

        const words = text.split(/(\s+)/);
        let wordIndex = 0;

        function type() {
            // HỦY NGAY LẬP TỨC hoạt họa gõ nếu người dùng đã chuyển phiên chat khác
            if (window.currentTypeSessionId !== expectedSessionId) {
                resolve();
                return;
            }

            if (wordIndex < words.length) {
                wrappingbubble._accumulatedText += words[wordIndex];
                wordIndex++;
                
                const currentWord = words[wordIndex - 1];
                const isWhitespace = currentWord.trim() === "";
                
                // TỐI ƯU HÓA: Chỉ parse cú pháp Markdown đắt đỏ khi phát hiện khoảng trắng, hết câu, hoặc định kỳ mỗi 3 từ
                if (isWhitespace || wordIndex === words.length || wordIndex % 3 === 0) {
                    activeMsgText.innerHTML = markdownToHTML(wrappingbubble._accumulatedText);
                }
                
                UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
                
                const wordDelay = isWhitespace ? 5 : typeSpeed * 1.2;
                setTimeout(type, wordDelay);
            } else {
                activeMsgText.innerHTML = markdownToHTML(wrappingbubble._accumulatedText);
                addCopyButtons(activeMsgText); // Thêm nút copy duy nhất 1 lần khi xong để tối ưu CPU
                resolve();
            }
        }
        type();
    });
}

async function processSegment(segments) {
    let thoughts = "";
    let normalMessages = [];

    for (const seg of segments) {
        if (seg.tone === "thinking" || seg.isThought) {
            thoughts += seg.message;
        } else {
            normalMessages.push(seg);
        }
    }

    if (wrappingbubble) {
        const textNode = wrappingbubble.querySelector('.message-text');
        if (textNode && textNode.textContent === '...') {
            wrappingbubble.remove();
            wrappingbubble = null;
        }
    }

    let isFirstSegment = true;
    for (const seg of normalMessages) {
        const isMcp = seg.tone === "mcp-call" || seg.tone === "mcp-result" || 
                      (typeof seg.message === "string" && (seg.message.startsWith('🛠️') || seg.message.startsWith('📥')));

        if (isMcp) {
            addChatMessage('bot', seg.message, null, thoughts, null, [], seg.id);
            thoughts = ""; 
            continue;
        }

        if (!wrappingbubble) {
            let classificationClass = "";
            if (seg.message && seg.message.startsWith("[ERROR]")) classificationClass = "error";
            else if (seg.message && seg.message.startsWith("[WARNING]")) classificationClass = "warning";
            else if (seg.message && seg.message.startsWith("[INFO]")) classificationClass = "info";

            wrappingbubble = addChatMessage('bot', '...', null, thoughts);
            thoughts = ""; 
            
            if (classificationClass) {
                wrappingbubble.classList.add(classificationClass);
            }

            const simulatedDelay = seg.delay !== undefined ? seg.delay : 0;
            if (simulatedDelay > 0) {
                await delay(simulatedDelay);
            }
        }

        let cleanText = seg.message || "";
        if (cleanText.startsWith("[ERROR]")) cleanText = cleanText.replace("[ERROR]", "").trim();
        else if (cleanText.startsWith("[WARNING]")) cleanText = cleanText.replace("[WARNING]", "").trim();
        else if (cleanText.startsWith("[INFO]")) cleanText = cleanText.replace("[INFO]", "").trim();

        await typeMessage(cleanText, isFirstSegment);
        isFirstSegment = false;

        // TTS được chạy bất đồng bộ để tránh việc block hoạt họa in chữ của đoạn chat sau đó
        window.electronAPI.synthesizeSpeech({ ...seg, message: cleanText })
            .then(audioData => {
                if (audioData) {
                    if (currentAudio) currentAudio.pause();
                    return playAudio(audioData);
                }
            })
            .catch(error => {
                console.error("TTS Synthesis / Playback error:", error);
            });
    }

    if (wrappingbubble) {
        const timeSpan = wrappingbubble.querySelector('.time');
        if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();
        wrappingbubble = null;
    }
    updateTokenEstimate();
}

export function clearChatQueue() {
    responseQueue = [];
    isProcessingQueue = false;
    wrappingbubble = null;
    streamingBubble = null;
    if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
    }
    if (streamUpdateTimeout) {
        clearTimeout(streamUpdateTimeout);
        streamUpdateTimeout = null;
    }
    // Tăng mã token session gõ để hủy các luồng typeMessage cũ đang chạy bất đồng bộ
    window.currentTypeSessionId = (window.currentTypeSessionId || 0) + 1;
}

function requestStreamRender() {
    if (streamUpdateTimeout) return;
    
    const now = Date.now();
    const renderDelay = Math.max(0, 60 - (now - lastStreamUpdate)); // Giới hạn tần suất render DOM tối đa ~16 FPS để giảm tải CPU
    
    streamUpdateTimeout = setTimeout(() => {
        streamUpdateTimeout = null;
        lastStreamUpdate = Date.now();
        
        if (!streamingBubble) return;
        
        // Render khối tin nhắn chính
        const activeMsgText = streamingBubble.querySelector('.message-text');
        if (activeMsgText && streamingBubble._accumulatedText !== undefined) {
            if (activeMsgText.textContent === "...") {
                activeMsgText.textContent = "";
            }
            activeMsgText.innerHTML = markdownToHTML(streamingBubble._accumulatedText);
            if (streamingBubble._accumulatedText.startsWith("[ERROR]")) {
                streamingBubble.classList.add('error');
            }
        }
        
        // Render khối suy nghĩ (Thinking)
        const thoughtContent = streamingBubble.querySelector('.thought-content');
        if (thoughtContent && streamingBubble._accumulatedThoughts !== undefined) {
            thoughtContent.innerHTML = markdownToHTML(streamingBubble._accumulatedThoughts);
        }
        
        UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
    }, renderDelay);
}

function handleStreamingChunk(seg) {
    if (seg.isDone) {
        if (streamingBubble) {
            const timeSpan = streamingBubble.querySelector('.time');
            if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();

            const activeMsgText = streamingBubble.querySelector('.message-text');
            if (activeMsgText) {
                const finalContent = streamingBubble._accumulatedText || "";
                if (!finalContent.trim()) {
                    streamingBubble.remove();
                } else {
                    activeMsgText.innerHTML = markdownToHTML(finalContent);
                    addCopyButtons(activeMsgText);
                }
            }

            const thoughtContainer = streamingBubble.querySelector('.thought-container');
            if (thoughtContainer) {
                thoughtContainer.classList.add('collapsed');
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
                    addCopyButtons(thoughtContent);
                }
            }
        }
        streamingBubble = null;
        updateTokenEstimate();
        initHistory();

        // Tự động nạp lại lịch sử phiên để gán các nút thao tác nhanh dựa vào index thực tế
        if (window.currentActiveFilename) {
            loadSessionToChat(window.currentActiveFilename);
        }
        return;
    }

    if (seg.message === "...") {
        return;
    }

    if (!streamingBubble) {
        if (wrappingbubble) {
            wrappingbubble.remove();
            wrappingbubble = null;
        }
        
        streamingBubble = addChatMessage('bot', '');
        const activeMsgText = streamingBubble.querySelector('.message-text');
        activeMsgText.textContent = "...";
        streamingBubble._accumulatedText = "";
    }

    if (seg.isThought) {
        let thoughtContainer = streamingBubble.querySelector('.thought-container');
        let thoughtContent = streamingBubble.querySelector('.thought-content');
        
        if (!thoughtContainer) {
            thoughtContainer = document.createElement('div');
            thoughtContainer.className = 'thought-container';
            
            const thoughtHeader = document.createElement('div');
            thoughtHeader.className = 'thought-header';
            thoughtHeader.textContent = '🧠 Thinking Process';
            
            thoughtContent = document.createElement('div');
            thoughtContent.className = 'thought-content';
            
            thoughtContainer.appendChild(thoughtHeader);
            thoughtContainer.appendChild(thoughtContent);
            
            thoughtContainer.addEventListener('click', (e) => {
                e.stopPropagation();
                thoughtContainer.classList.toggle('collapsed');
            });
            
            streamingBubble.insertBefore(thoughtContainer, streamingBubble.firstChild);
        }
        
        if (!streamingBubble._accumulatedThoughts) {
            streamingBubble._accumulatedThoughts = "";
        }
        streamingBubble._accumulatedThoughts += seg.message;
        thoughtContent.innerHTML = markdownToHTML(streamingBubble._accumulatedThoughts);
    } else {
        const thoughtContainer = streamingBubble.querySelector('.thought-container');
        if (thoughtContainer && !thoughtContainer.classList.contains('collapsed')) {
            thoughtContainer.classList.add('collapsed');
            const thoughtContent = thoughtContainer.querySelector('.thought-content');
            if (thoughtContent) {
                thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
                addCopyButtons(thoughtContent);
            }
        }

        const activeMsgText = streamingBubble.querySelector('.message-text');
        if (activeMsgText) {
            if (activeMsgText.textContent === "...") {
                activeMsgText.textContent = "";
            }
            streamingBubble._accumulatedText += seg.message;
            activeMsgText.innerHTML = markdownToHTML(streamingBubble._accumulatedText);

            if (streamingBubble._accumulatedText.startsWith("[ERROR]")) {
                streamingBubble.classList.add('error');
            }
        }
    }
    
    UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
}

function playAudio(audioPath) {
    return new Promise((resolve, reject) => {
        if (!audioPath) { resolve(); return; }
        if (currentAudio) { currentAudio.pause(); currentAudio = null; }

        const audio = new Audio(audioPath);
        currentAudio = audio;
        audio.onended = () => { currentAudio = null; resolve(); };
        audio.onerror = () => resolve();
        audio.play().catch(() => resolve());
    });
}

async function loadChatHistory() {
    UIElements.chatWindow.innerHTML = '<div style="text-align: center; margin: 20px; color: #b9bbbe;">Loading history...</div>';
    await initHistory();
    
    const firstItem = document.querySelector('.sidebar-history-item');
    if (firstItem) {
        firstItem.click();
    } else {
        const newChatButton = document.getElementById('new-chat-button');
        if (newChatButton) newChatButton.click();
    }
}

async function handleIncomingResponse(message) {
    responseQueue.push(message);
    if (!isProcessingQueue) {
        isProcessingQueue = true;
        while (responseQueue.length > 0) {
            const nextMsg = responseQueue.shift();
            try {
                await processSegment(nextMsg);
            } catch (err) {
                console.error("Error processing queue segment:", err);
            }
        }
        isProcessingQueue = false;

        // Tự động nạp lại lịch sử phiên ở chế độ Neuro (non-stream) để hiển thị các nút thao tác nhanh
        if (window.currentActiveFilename) {
            loadSessionToChat(window.currentActiveFilename);
        }
    }
}

export async function loadSessionToChat(filename) {
    clearChatQueue();

    window.currentActiveFilename = filename;

    UIElements.chatWindow.innerHTML = '<div style="text-align: center; margin: 20px; color: #b9bbbe;">Loading session...</div>';
    const sessionData = await window.electronAPI.loadHistorySession(filename);
    UIElements.chatWindow.innerHTML = '';
    
    if (!sessionData || !sessionData.turns) {
        addChatMessage('system', 'Empty session or failed to load.');
        return;
    }

    let displayName = sessionData.title || "New Conversation";
    document.getElementById('active-chat-title').textContent = displayName;

    document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
    const matchingItem = document.querySelector(`.sidebar-history-item[data-filename="${filename}"]`);
    if (matchingItem) {
        matchingItem.classList.add('active');
    }

    let thoughtsBuffer = "";
    let lastDateStr = "";

    sessionData.turns.forEach((turn, index) => {
        let textToDisplay = turn.text;
        let currentThoughts = turn.isThought ? turn.text : "";

        const turnDate = new Date(turn.createTime).toLocaleDateString();
        if (turnDate !== lastDateStr) {
            if (index > 0) {
                addDateSeparator(turnDate);
            }
            lastDateStr = turnDate;
        }

        if (!turn.isThought && typeof textToDisplay === 'string' && textToDisplay.trim().startsWith('{')) {
            try {
                let cleaned = textToDisplay.trim();
                if (cleaned.startsWith("```json")) {
                    cleaned = cleaned.slice(7);
                } else if (cleaned.startsWith("```")) {
                    cleaned = cleaned.slice(3);
                }
                if (cleaned.endsWith("```")) {
                    cleaned = cleaned.slice(0, -3);
                }
                cleaned = cleaned.trim();
                
                const parsedObj = JSON.parse(cleaned);
                if (parsedObj && parsedObj.segments) {
                    textToDisplay = parsedObj.segments
                        .filter(seg => !seg.isThought && seg.tone !== 'thinking')
                        .map(seg => seg.message || "")
                        .join('\n');
                    
                    const thinkingText = parsedObj.segments
                        .filter(seg => seg.isThought || seg.tone === 'thinking')
                        .map(seg => seg.message || "")
                        .join('\n');
                    
                    if (thinkingText) {
                        thoughtsBuffer += thinkingText + "\n";
                    }
                } else if (parsedObj && parsedObj.message) {
                    textToDisplay = parsedObj.message;
                }
            } catch (e) {}
        }

        if (turn.isThought) {
            thoughtsBuffer += currentThoughts + "\n";
            return;
        }

        const sender = (turn.role === 'model' || turn.role === 'system') ? 'bot' : 'user';
        const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        
        // Nạp đầy đủ toolCalls và toolResult của turn lịch sử vào giao diện
        addChatMessage(
            sender, 
            textToDisplay, 
            turn.createTime, 
            thoughtsBuffer.trim(), 
            index, 
            turnAttachments,
            null, // callId
            turn.toolCalls,
            turn.toolResult
        );
        thoughtsBuffer = "";
    });

    UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
    updateTokenEstimate();
    
    const chatTabButton = document.querySelector('[data-tab="chat"]');
    if (chatTabButton) chatTabButton.click();
}

export async function initChat() {
    UIElements.recordButton = document.getElementById('record-button');
    UIElements.stopRecordButton = document.getElementById('stop-record-button');

    UIElements.sendButton.addEventListener('click', handleSend);
    
    UIElements.chatInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = this.scrollHeight + 'px';
    });

    const config = await window.electronAPI.getConfig();
    const sendKeybind = config.send_keybind || "ctrl_enter";

    UIElements.chatInput.addEventListener('keydown', (e) => {
        if (sendKeybind === "ctrl_enter") {
            if (e.key === 'Enter' && e.ctrlKey) {
                e.preventDefault();
                handleSend();
            }
        } else {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
            }
        }
    });

    const fileInput = document.getElementById('media-attachment-input');
    const attachBtn = document.getElementById('attach-media-button');

    if (attachBtn && fileInput) {
        attachBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async (e) => {
            const files = e.target.files;
            if (files && files.length > 0) {
                for (let i = 0; i < files.length; i++) {
                    await handleFileAttachment(files[i]);
                }
                updateAttachmentPreview();
            }
        });
    }

    initDragAndDrop();

    window.chatActions = {
        rerun: async (index) => {
            const filename = window.currentActiveFilename;
            if (!filename) return;

            const sessionData = await window.electronAPI.loadHistorySession(filename);
            if (!sessionData || !sessionData.turns) return;

            const targetTurn = sessionData.turns[index];
            if (!targetTurn) return;

            let modelTurnIndex = index;
            if (targetTurn.role === 'user') {
                modelTurnIndex = index + 1;
            }

            const messages = document.querySelectorAll('.message[data-index]');
            messages.forEach(msg => {
                const idx = parseInt(msg.dataset.index, 10);
                if (idx >= modelTurnIndex) {
                    msg.remove();
                }
            });

            wrappingbubble = null;
            streamingBubble = null;

            await window.electronAPI.rerunTurn({ filename, index });
            loadSessionToChat(filename);
        },
        delete: async (index) => {
            const filename = window.currentActiveFilename;
            if (!filename) return;
            if (confirm("Are you sure you want to delete this specific turn?")) {
                const res = await window.electronAPI.deleteTurn({ filename, index });
                if (res.success) {
                    loadSessionToChat(filename);
                }
            }
        },
        branch: async (index) => {
            const filename = window.currentActiveFilename;
            if (!filename) return;
            const res = await window.electronAPI.branchSession({ filename, index });
            if (res.success) {
                await initHistory();
                loadSessionToChat(res.filename);
            }
        }
    };

    window.electronAPI.onBotResponse(({ type, message, meta }) => {
        if (type === 'error') {
            // Chặn lỗi in nhầm từ các phiên cũ đang chạy nền
            if (meta && meta.filename && window.currentActiveFilename && meta.filename !== window.currentActiveFilename) {
                return;
            }

            if (wrappingbubble) {
                wrappingbubble.remove();
                wrappingbubble = null;
            }
            
            alert(`[System Error] ${message}`);
            addChatMessage('bot', `[ERROR] ${message}`);
            return;
        }

        if (type !== 'bot') return;

        // CHỐNG STREAMING CHÉO: Chặn in chữ nếu session của phản hồi không khớp với session đang xem
        if (meta && meta.filename && window.currentActiveFilename && meta.filename !== window.currentActiveFilename) {
            console.log(`Ignoring response from inactive session: ${meta.filename}`);
            return;
        }

        if (typeof message === 'string') {
            if (message === '...') {
                if (!wrappingbubble) wrappingbubble = addChatMessage('bot', '...');
                UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
                return;
            } else {
                message = [{ message }];
            }
        }

        const firstSeg = message[0];
        if (firstSeg && firstSeg.isChunk) {
            handleStreamingChunk(firstSeg);
            return;
        }

        handleIncomingResponse(message);
    });

    loadChatHistory();
}