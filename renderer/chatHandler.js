import { UIElements, addChatMessage, addDateSeparator, markdownToHTML, addCopyButtons } from './uiMng.js';
import { initHistory } from './historyHandler.js';

let wrappingbubble = null;
let streamingBubble = null;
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

        const attachmentsForUI = attachedFiles.map(file => {
            if (file.type === 'image' || file.type === 'video') {
                return {
                    type: file.type,
                    name: file.name,
                    mimeType: file.mimeType,
                    cloudUrl: file.previewUrl 
                };
            } else {
                return {
                    type: 'text',
                    name: file.name
                };
            }
        });

        addChatMessage('user', message, null, "", null, attachmentsForUI);

        const attachmentsForPayload = attachedFiles.map(file => {
            return {
                type: file.type,
                name: file.name,
                mimeType: file.mimeType,
                path: file.path 
            };
        });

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
    const tmplChip = document.getElementById('tmpl-preview-chip');

    attachedFiles.forEach((file, index) => {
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
            video.autoplay = false;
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
            if (file.previewUrl) {
                URL.revokeObjectURL(file.previewUrl);
            }
            attachedFiles.splice(index, 1);
            updateAttachmentPreview();
        });

        previewContainer.appendChild(clone);
    });
}

async function handleFileAttachment(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    
    const imageExtensions = window.projectConstants?.extensions?.image || ['png', 'jpg', 'jpeg', 'gif', 'webp'];
    const videoExtensions = window.projectConstants?.extensions?.video || ['mp4', 'mov', 'avi', 'mkv', 'webm'];
    const textExtensions = window.projectConstants?.extensions?.text || ['txt', 'js', 'py', 'java', 'cpp', 'h', 'css', 'html', 'json', 'md', 'ts', 'sh', 'sql'];

    const isImage = file.type.startsWith('image/') || imageExtensions.includes(ext);
    const isVideo = file.type.startsWith('video/') || videoExtensions.includes(ext);
    const isText = file.type.startsWith('text/') || textExtensions.includes(ext);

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

    if (isImage || isVideo) {
        attachedFiles.push({
            type: isImage ? 'image' : 'video',
            name: file.name,
            mimeType: mimeType || (isImage ? 'image/jpeg' : 'video/mp4'),
            path: file.path, 
            previewUrl: URL.createObjectURL(file) 
        });
    } else if (isText) {
        attachedFiles.push({
            type: 'text',
            name: file.name,
            path: file.path,
            previewUrl: null
        });
    } else {
        alert(window.getString('unsupportedFile', file.name));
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
    const expectedSessionId = window.currentTypeSessionId; 
    
    const typeSpeed = window.projectConstants?.typing?.speed;
    const whitespaceDelay = window.projectConstants?.typing?.whitespaceDelay;
    const multiplier = window.projectConstants?.typing?.speedMultiplier;

    if (typeSpeed === undefined || whitespaceDelay === undefined || multiplier === undefined) {
        console.debug("[chatHandler.js] Centralized typing configuration variables are missing.");
    }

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
        let lastRenderTime = 0;

        function type() {
            if (window.currentTypeSessionId !== expectedSessionId) {
                resolve();
                return;
            }

            if (wordIndex < words.length) {
                wrappingbubble._accumulatedText += words[wordIndex];
                wordIndex++;
                
                const currentWord = words[wordIndex - 1];
                const isWhitespace = currentWord.trim() === "";
                
                const now = Date.now();
                const isLastWord = wordIndex === words.length;
                
                if (isLastWord || (now - lastRenderTime > 100)) {
                    activeMsgText.innerHTML = markdownToHTML(wrappingbubble._accumulatedText);
                    lastRenderTime = now;
                } else {
                    activeMsgText.textContent = wrappingbubble._accumulatedText;
                    activeMsgText.style.whiteSpace = 'pre-wrap';
                }
                
                const chatWindow = UIElements.chatWindow;
                if (chatWindow) {
                    const isNearBottom = chatWindow.scrollHeight - chatWindow.scrollTop - chatWindow.clientHeight < 150;
                    if (isNearBottom) {
                        chatWindow.scrollTop = chatWindow.scrollHeight;
                    }
                }
                
                const wordDelay = isWhitespace ? (whitespaceDelay || 5) : (typeSpeed || 16) * (multiplier || 1.2);
                setTimeout(type, wordDelay);
            } else {
                activeMsgText.innerHTML = markdownToHTML(wrappingbubble._accumulatedText);
                addCopyButtons(activeMsgText); 
                resolve();
            }
        }
        type();
    });
}

async function processSegment(segments) {
    let thoughts = "";
    let normalMessages = [];
    const expectedSessionId = window.currentTypeSessionId; 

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

        if (seg.tone && window.triggerLive2DEmotion) {
            window.triggerLive2DEmotion(seg.tone);
        }

        await typeMessage(cleanText, isFirstSegment);
        isFirstSegment = false;

        if (window.currentTypeSessionId !== expectedSessionId) return;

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
    if (attachedFiles && attachedFiles.length > 0) {
        attachedFiles.forEach(file => {
            if (file.previewUrl) {
                URL.revokeObjectURL(file.previewUrl);
            }
        });
        attachedFiles = [];
        updateAttachmentPreview();
    }
    window.currentTypeSessionId = (window.currentTypeSessionId || 0) + 1;
}

function requestStreamRender() {
    if (streamUpdateTimeout) return;
    
    const now = Date.now();
    const interval = window.projectConstants?.typing?.streamRenderIntervalMs;
    if (interval === undefined) {
        console.debug("[chatHandler.js] Centralized streamRenderIntervalMs constant is missing.");
    }
    const renderDelay = Math.max(0, (interval || 60) - (now - lastStreamUpdate)); 
    
    streamUpdateTimeout = setTimeout(() => {
        streamUpdateTimeout = null;
        lastStreamUpdate = Date.now();
        
        if (!streamingBubble) return;
        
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
        
        const thoughtContent = streamingBubble.querySelector('.thought-content');
        if (thoughtContent && streamingBubble._accumulatedThoughts !== undefined) {
            thoughtContent.innerHTML = markdownToHTML(streamingBubble._accumulatedThoughts);
        }
        
        const chatWindow = UIElements.chatWindow;
        if (chatWindow) {
            const isNearBottom = chatWindow.scrollHeight - chatWindow.scrollTop - chatWindow.clientHeight < 150;
            if (isNearBottom) {
                chatWindow.scrollTop = chatWindow.scrollHeight;
            }
        }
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
            thoughtHeader.textContent = window.getString('thinkingProcess');
            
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
        
        requestStreamRender();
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
            
            requestStreamRender();
        }
    }
}

function playAudio(audioPath) {
    return new Promise((resolve, reject) => {
        if (!audioPath) { resolve(); return; }
        if (currentAudio) { currentAudio.pause(); currentAudio = null; }

        const audio = new Audio(audioPath);
        currentAudio = audio;

        if (window.live2dMouthSync) {
            window.live2dMouthSync(audio);
        }

        audio.onended = () => { currentAudio = null; resolve(); };
        audio.onerror = () => resolve();
        audio.play().catch(() => resolve());
    });
}

async function loadChatHistory() {
    UIElements.chatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${window.getString('loadingHistory')}</div>`;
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

        if (window.currentActiveFilename) {
            loadSessionToChat(window.currentActiveFilename);
        }
    }
}

export async function loadSessionToChat(filename) {
    clearChatQueue();

    window.currentActiveFilename = filename;

    UIElements.chatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${window.getString('loadingSession')}</div>`;
    const sessionData = await window.electronAPI.loadHistorySession(filename);
    UIElements.chatWindow.innerHTML = '';
    
    if (!sessionData || !sessionData.turns) {
        addChatMessage('system', window.getString('emptySession'));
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
        let textToDisplay = turn.text || "";
        let currentThoughts = turn.isThought ? turn.text : "";

        const turnDate = new Date(turn.createTime).toLocaleDateString();
        if (turnDate !== lastDateStr) {
            if (index > 0) {
                addDateSeparator(turnDate);
            }
            lastDateStr = turnDate;
        }

        if (!turn.isThought && typeof textToDisplay === 'string' && textToDisplay.includes('<think>')) {
            const thinkRegex = /<think>([\s\S]*?)<\/think>/gi;
            textToDisplay = textToDisplay.replace(thinkRegex, (match, p1) => {
                thoughtsBuffer += p1.trim() + "\n";
                return "";
            }).trim();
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
        
        addChatMessage(
            sender, 
            textToDisplay, 
            turn.createTime, 
            thoughtsBuffer.trim(), 
            index, 
            turnAttachments,
            null, 
            turn.toolCalls,
            turn.toolResult,
            turn.metadata // [CẬP NHẬT] Chuyển tiếp metadata cho hàm kết xuất UI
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
    const sendKeybind = config.sendKeybind || "ctrl_enter";

    const codingModeBadge = document.getElementById('coding-mode-badge');
    if (codingModeBadge) {
        codingModeBadge.style.display = config.coding_mode_active ? 'inline-block' : 'none';
    }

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
            if (confirm(window.getString('confirmDeleteTurn'))) {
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
            if (meta && meta.filename && window.currentActiveFilename && meta.filename !== window.currentActiveFilename) {
                return;
            }

            if (wrappingbubble) {
                wrappingbubble.remove();
                wrappingbubble = null;
            }
            
            alert(window.getString('systemError', message));
            addChatMessage('bot', `[ERROR] ${message}`);
            return;
        }

        if (type !== 'bot') return;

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
