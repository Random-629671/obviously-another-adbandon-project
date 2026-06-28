// File: renderer/chatHandler.js

import { UIElements, addChatMessage, addDateSeparator, markdownToHTML, addCopyButtons } from './uiMng.js';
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

// Hoạt họa gõ chữ tối ưu: chạy theo cụm từ thay vì ký tự đơn để ngăn ngừa quá tải render DOM
function typeMessage(text, isFirstSegment) {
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

        // Tách văn bản thành mảng các từ và khoảng trắng để duyệt hoạt họa
        const words = text.split(/(\s+)/);
        let wordIndex = 0;

        function type() {
            if (wordIndex < words.length) {
                wrappingbubble._accumulatedText += words[wordIndex];
                wordIndex++;
                activeMsgText.innerHTML = markdownToHTML(wrappingbubble._accumulatedText);
                addCopyButtons(activeMsgText); // Cập nhật nút copy tức thời nếu có code block
                
                UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
                
                // Trì hoãn nhẹ hơn cho khoảng trắng, dài hơn cho từ ngữ
                const wordDelay = words[wordIndex - 1].trim() === "" ? 5 : typeSpeed * 2.5;
                setTimeout(type, wordDelay);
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

            // Kết xuất định dạng lần cuối hoàn chỉnh khi luồng stream kết thúc
            const activeMsgText = streamingBubble.querySelector('.message-text');
            if (activeMsgText) {
                const finalContent = streamingBubble._accumulatedText || activeMsgText.textContent;
                activeMsgText.innerHTML = markdownToHTML(finalContent);
                addCopyButtons(activeMsgText);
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
        streamingBubble._accumulatedText = ""; // Biến lưu trữ văn bản thô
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
        
        thoughtContent.textContent += seg.message;
        // Định dạng Markdown thời gian thực cho Thoughts
        thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
        addCopyButtons(thoughtContent);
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
            // Tích lũy văn bản stream và liên tục định dạng HTML thời gian thực thay vì đợi kết thúc
            streamingBubble._accumulatedText += seg.message;
            activeMsgText.innerHTML = markdownToHTML(streamingBubble._accumulatedText);
            addCopyButtons(activeMsgText); // Tạo nút copy tức thời khi các khối code đang xuất hiện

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