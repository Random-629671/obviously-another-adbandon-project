import { UIElements, addChatMessage, addDateSeparator } from './uiMng.js';
import { initHistory } from './historyHandler.js';

let wrappingbubble = null;
let streamingBubble = null;
const typeSpeed = 16;
let currentAudio = null;
let isRecording = false;
let attachedMedia = null;
let attachedFiles = []; 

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

        // Đóng gói mảng attachments cho cả ảnh lẫn file text
        const attachmentsForPayload = attachedFiles.map(file => {
            if (file.type === 'image') {
                return {
                    type: 'image',
                    mimeType: file.mimeType,
                    data: file.data
                };
            } else {
                return {
                    type: 'text',
                    name: file.name,
                    data: file.text // Nội dung thô của file văn bản
                };
            }
        });

        // Vẽ bubble chat của người dùng kèm danh sách tệp đính kèm để xem trước
        addChatMessage('user', message, null, "", null, attachmentsForPayload);

        // Gửi payload sạch xuống Main Process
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
        } else {
            // Hiển thị icon File nếu là tệp text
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
    const isImage = file.type.startsWith('image/');
    const isText = file.type.startsWith('text/') || 
                   ['js', 'json', 'css', 'py', 'md', 'txt', 'html', 'cpp', 'c', 'sh', 'bat', 'ts'].includes(file.name.split('.').pop().toLowerCase());

    if (isImage) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                attachedFiles.push({
                    type: 'image',
                    name: file.name,
                    mimeType: file.type,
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
        alert(`Unsupported file type: ${file.name}. Only images and standard text files are supported.`);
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

function typeMessage(text, isFirstSegment) {
    return new Promise(resolve => {
        let i = 0;
        const activeMsgText = wrappingbubble.querySelector('.message-text');
        
        // Khởi tạo bộ lưu trữ văn bản cộng dồn nếu là phân đoạn đầu tiên
        if (isFirstSegment) {
            wrappingbubble._accumulatedText = "";
            
            // TỐI ƯU HÓA HỘP SUY NGHĨ (NEURO MODE):
            // Thu gọn hộp suy nghĩ ngay khi bắt đầu hiển thị/đánh chữ cho phân đoạn text đầu tiên
            const thoughtContainer = wrappingbubble.querySelector('.thought-container');
            if (thoughtContainer && !thoughtContainer.classList.contains('collapsed')) {
                thoughtContainer.classList.add('collapsed');
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
                }
            }
        }

        function type() {
            if (i < text.length) {
                wrappingbubble._accumulatedText += text.charAt(i);
                activeMsgText.innerHTML = markdownToHTML(wrappingbubble._accumulatedText);
                i++;
                UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
                setTimeout(type, typeSpeed);
            } else {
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

    // Nếu tồn tại bong bóng giữ chỗ "..." thô, xóa nó đi để vẽ lại có kèm thoughts và CSS phân cấp
    if (wrappingbubble) {
        const textNode = wrappingbubble.querySelector('.message-text');
        if (textNode && textNode.textContent === '...') {
            wrappingbubble.remove();
            wrappingbubble = null;
        }
    }

    let isFirstSegment = true;
    for (const seg of normalMessages) {
        if (!wrappingbubble) {
            let classificationClass = "";
            if (seg.message.startsWith("[ERROR]")) classificationClass = "error";
            else if (seg.message.startsWith("[WARNING]")) classificationClass = "warning";
            else if (seg.message.startsWith("[INFO]")) classificationClass = "info";

            wrappingbubble = addChatMessage('bot', '...', null, thoughts);
            
            if (classificationClass) {
                wrappingbubble.classList.add(classificationClass);
            }

            const simulatedDelay = seg.delay !== undefined ? seg.delay : 0;
            if (simulatedDelay > 0) {
                await delay(simulatedDelay);
            }
        }

        let cleanText = seg.message;
        if (cleanText.startsWith("[ERROR]")) cleanText = cleanText.replace("[ERROR]", "").trim();
        else if (cleanText.startsWith("[WARNING]")) cleanText = cleanText.replace("[WARNING]", "").trim();
        else if (cleanText.startsWith("[INFO]")) cleanText = cleanText.replace("[INFO]", "").trim();

        await typeMessage(cleanText, isFirstSegment);
        isFirstSegment = false;

        try {
            if (currentAudio) currentAudio.pause();
            const audioData = await window.electronAPI.synthesizeSpeech({ ...seg, message: cleanText });
            if (audioData) await playAudio(audioData);
        } catch (error) {
            console.error("Failed to play: ", error);
        }
    }

    if (wrappingbubble) {
        const timeSpan = wrappingbubble.querySelector('.time');
        if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();
    }
    wrappingbubble = null;
    updateTokenEstimate();
}

function handleStreamingChunk(seg) {
    if (seg.isDone) {
        if (streamingBubble) {
            const timeSpan = streamingBubble.querySelector('.time');
            if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();

            // Định dạng lại toàn bộ Markdown khi luồng Stream kết thúc thành công
            const activeMsgText = streamingBubble.querySelector('.message-text');
            if (activeMsgText) {
                activeMsgText.innerHTML = markdownToHTML(activeMsgText.textContent);
            }

            // Thực hiện tự động thu gọn hộp suy nghĩ và định dạng markdown khi phản hồi xong
            const thoughtContainer = streamingBubble.querySelector('.thought-container');
            if (thoughtContainer) {
                thoughtContainer.classList.add('collapsed');
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
                }
            }
        }
        streamingBubble = null;
        updateTokenEstimate();
        initHistory();
        return;
    }

    if (!streamingBubble) {
        if (wrappingbubble) {
            wrappingbubble.remove();
            wrappingbubble = null;
        }
        
        streamingBubble = addChatMessage('bot', '');
        const activeMsgText = streamingBubble.querySelector('.message-text');
        activeMsgText.textContent = "";
    }

    if (seg.isThought) {
        let thoughtContainer = streamingBubble.querySelector('.thought-container');
        let thoughtContent = streamingBubble.querySelector('.thought-content');
        
        if (!thoughtContainer) {
            thoughtContainer = document.createElement('div');
            thoughtContainer.className = 'thought-container'; // Không chứa class collapsed khi đang stream
            
            const thoughtHeader = document.createElement('div');
            thoughtHeader.className = 'thought-header';
            thoughtHeader.textContent = '🧠 Thinking Process';
            
            thoughtContent = document.createElement('div');
            thoughtContent.className = 'thought-content';
            
            thoughtContainer.appendChild(thoughtHeader);
            thoughtContainer.appendChild(thoughtContent);
            
            // Đăng ký sự kiện click cho các thought process container tạo động thời gian thực
            thoughtContainer.addEventListener('click', (e) => {
                e.stopPropagation();
                thoughtContainer.classList.toggle('collapsed');
            });
            
            streamingBubble.insertBefore(thoughtContainer, streamingBubble.firstChild);
        }
        
        thoughtContent.textContent += seg.message;
    } else {
        // TỐI ƯU HÓA HỘP SUY NGHĨ (STREAMING MODE):
        // Nếu có phản hồi bình thường đầu tiên, tự động thu gọn hộp suy nghĩ đang mở (nếu có)
        const thoughtContainer = streamingBubble.querySelector('.thought-container');
        if (thoughtContainer && !thoughtContainer.classList.contains('collapsed')) {
            thoughtContainer.classList.add('collapsed');
            const thoughtContent = thoughtContainer.querySelector('.thought-content');
            if (thoughtContent) {
                // Định dạng lại nội dung markdown của thoughts ngay khi đóng
                thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
            }
        }

        const activeMsgText = streamingBubble.querySelector('.message-text');
        if (activeMsgText) {
            if (activeMsgText.textContent === "...") {
                activeMsgText.textContent = "";
            }
            activeMsgText.textContent += seg.message;

            if (activeMsgText.textContent.startsWith("[ERROR]")) {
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
    
    // Tự động chọn cuộc hội thoại mới nhất để hiển thị và highlight indicator
    const firstItem = document.querySelector('.sidebar-history-item');
    if (firstItem) {
        firstItem.click();
    } else {
        const newChatButton = document.getElementById('new-chat-button');
        if (newChatButton) newChatButton.click();
    }
}

export async function loadSessionToChat(filename) {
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

        const sender = turn.role === 'model' ? 'bot' : 'user';
        
        // Khôi phục mảng attachments linh hoạt
        const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        
        addChatMessage(sender, textToDisplay, turn.createTime, thoughtsBuffer.trim(), index, turnAttachments);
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

    // Khởi chạy Drag & Drop hệ thống
    initDragAndDrop();

    // Đăng ký Toàn bộ Logic xử lý các Turn Actions (Rerun, Delete, Branch)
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

            // UI TRUNCATION: Loại bỏ toàn bộ các bong bóng chat trong DOM từ modelTurnIndex trở đi.
            // Điều này đảm bảo giao diện luôn đồng bộ và trung thực với cơ sở dữ liệu.
            const messages = document.querySelectorAll('.message[data-index]');
            messages.forEach(msg => {
                const idx = parseInt(msg.dataset.index, 10);
                if (idx >= modelTurnIndex) {
                    msg.remove();
                }
            });

            // Reset trạng thái stream để vẽ bong bóng mới mượt mà
            wrappingbubble = null;
            streamingBubble = null;

            // Gửi lệnh xử lý xuống Main Process và đợi sinh xong câu trả lời mới
            await window.electronAPI.rerunTurn({ filename, index });

            // Nạp lại toàn bộ cấu trúc chat để đảm bảo đồng bộ hóa index và token count chính xác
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

    window.electronAPI.onBotResponse(({ type, message }) => {
        if (type !== 'bot') return;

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

        processSegment(message);
    });

    loadChatHistory();
}