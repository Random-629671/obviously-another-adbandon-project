import { UIElements, addChatMessage, addDateSeparator } from './uiMng.js';

let wrappingbubble = null;
let streamingBubble = null;
const typeSpeed = 16;
let currentAudio = null;

let mediaRecorder;
let audioChunks = [];
let isRecording = false;

let attachedMedia = null;

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function handleSend() {
    const message = UIElements.chatInput.value.trim();
    
    if (message || attachedMedia) {
        wrappingbubble = null;
        streamingBubble = null;

        if (isRecording) stopRecording();

        addChatMessage('user', message);

        let payload = message;

        if (attachedMedia) {
            payload = {
                message: message,
                attachment: attachedMedia
            };
            clearAttachedMedia();
        }

        window.electronAPI.sendMessage(payload);
        UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
        UIElements.chatInput.value = '';
    }
}

function clearAttachedMedia() {
    attachedMedia = null;
    const fileInput = document.getElementById('media-attachment-input');
    const previewContainer = document.getElementById('media-preview-container');
    const previewImg = document.getElementById('media-preview-img');

    if (fileInput) fileInput.value = '';
    if (previewContainer) previewContainer.style.display = 'none';
    if (previewImg) previewImg.src = '';
}

function typeMessage(text) {
    return new Promise(resolve => {
        let i = 0;
        const activeMsgText = wrappingbubble.querySelector('.message-text');
        activeMsgText.textContent = '';

        function type() {
            if (i < text.length) {
                activeMsgText.textContent += text.charAt(i);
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

    for (const seg of normalMessages) {
        if (!wrappingbubble) {
            wrappingbubble = addChatMessage('bot', '...', null, thoughts);
            const simulatedDelay = seg.delay !== undefined ? seg.delay : 0;
            if (simulatedDelay > 0) {
                await delay(simulatedDelay);
            }
        }

        await typeMessage(seg.message);

        try {
            if (currentAudio) currentAudio.pause();
            const audioData = await window.electronAPI.synthesizeSpeech(seg);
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
}

/**
 * Xử lý kết xuất ký tự nhận được liên tục từ stream thô của API.
 * Tự động tạo thẻ collapsible <details> và đẩy chữ suy nghĩ vào thời gian thực.
 */
function handleStreamingChunk(seg) {
    if (seg.isDone) {
        if (streamingBubble) {
            const timeSpan = streamingBubble.querySelector('.time');
            if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();
        }
        streamingBubble = null;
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

    // Nếu là dữ liệu suy nghĩ (thinking/reasoning thô)
    if (seg.isThought) {
        let details = streamingBubble.querySelector('.thought-details');
        let thoughtContent = streamingBubble.querySelector('.thought-content');
        
        if (!details) {
            details = document.createElement('details');
            details.className = 'thought-details';
            details.open = true; // Mở sẵn khối suy nghĩ khi đang stream
            
            const summary = document.createElement('summary');
            summary.textContent = 'Thinking Process';
            
            thoughtContent = document.createElement('pre');
            thoughtContent.className = 'thought-content';
            
            details.appendChild(summary);
            details.appendChild(thoughtContent);
            
            // Chèn khối suy nghĩ vào trước khối tin nhắn chính thức trong bóng chat
            const bubble = streamingBubble.querySelector('.chat-bubble');
            const activeMsgText = streamingBubble.querySelector('.message-text');
            bubble.insertBefore(details, activeMsgText);
        }
        
        thoughtContent.textContent += seg.message;
    } else {
        // Dữ liệu văn bản câu trả lời bình thường
        const activeMsgText = streamingBubble.querySelector('.message-text');
        if (activeMsgText) {
            if (activeMsgText.textContent === "...") {
                activeMsgText.textContent = "";
            }
            activeMsgText.textContent += seg.message;
        }
    }
    
    UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
}

function playAudio(audioPath) {
    return new Promise((resolve, reject) => {
        if (!audioPath) {
            resolve();
            return;
        }

        if (currentAudio) {
            currentAudio.pause();
            currentAudio = null;
        }

        const audio = new Audio(audioPath);
        currentAudio = audio;

        audio.onended = () => {
            currentAudio = null;
            resolve();
        };

        audio.onerror = (e) => {
            console.error("Audio playback error", e);
            resolve();
        };

        audio.play().catch(e => {
            console.error("Auto-play blocked or failed", e);
            resolve();
        });
    });
}

async function loadChatHistory() {
    UIElements.chatWindow.innerHTML = '<div style="text-align: center; margin: 20px; color: #b9bbbe;">Loading history...</div>';
    
    const sessions = await window.electronAPI.getHistorySessions();
    UIElements.chatWindow.innerHTML = '';

    if (!sessions || sessions.length === 0) {
        addChatMessage('system', 'No past conversations. Say something to get started.');
        await window.electronAPI.newChatSession();
        UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
        return;
    }

    const latestSession = sessions[sessions.length - 1];
    await loadSessionToChat(latestSession);

    setTimeout(() => {
        const sidebarItems = document.querySelectorAll('.sidebar-history-item');
        sidebarItems.forEach(item => {
            const titleSpan = item.querySelector('.sidebar-history-title');
            if (titleSpan) {
                let formattedTarget = latestSession.replace('.json', '');
                const match = formattedTarget.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})_(.+)$/);
                if (match) {
                    const [_, date, hr, min, sec, id] = match;
                    formattedTarget = `${date} ${hr}:${min}:${sec} (${id.substring(0, 6)})`;
                } else {
                    formattedTarget = formattedTarget.replace('history_', '').replace(/_/g, ' ');
                }

                if (titleSpan.textContent.trim() === formattedTarget.trim()) {
                    item.classList.add('active');
                }
            }
        });
    }, 150);
}

export async function loadSessionToChat(filename) {
    UIElements.chatWindow.innerHTML = '<div style="text-align: center; margin: 20px; color: #b9bbbe;">Loading session...</div>';
    const sessionData = await window.electronAPI.loadHistorySession(filename);
    UIElements.chatWindow.innerHTML = '';
    
    if (!sessionData || !sessionData.turns) {
        addChatMessage('system', 'Empty session or failed to load.');
        return;
    }

    let thoughtsBuffer = "";
    sessionData.turns.forEach(turn => {
        let textToDisplay = turn.text;
        let currentThoughts = turn.isThought ? turn.text : "";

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
                        .map(seg => seg.message)
                        .join('\n');
                    
                    const thinkingText = parsedObj.segments
                        .filter(seg => seg.isThought || seg.tone === 'thinking')
                        .map(seg => seg.message)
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
        addChatMessage(sender, textToDisplay, turn.createTime, thoughtsBuffer.trim());
        thoughtsBuffer = "";
    });

    UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
    
    const chatTabButton = document.querySelector('[data-tab="chat"]');
    if (chatTabButton) chatTabButton.click();
}

export async function initChat() {
    UIElements.recordButton = document.getElementById('record-button');
    UIElements.stopRecordButton = document.getElementById('stop-record-button');

    UIElements.sendButton.addEventListener('click', handleSend);
    
    // Tách sự kiện lắng nghe bàn phím của ô chat
    UIElements.chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault(); // Ngăn ô nhập tự xuống dòng khi gõ Enter thường
            handleSend();
        }
    });

    const attachBtn = document.getElementById('attach-media-button');
    const fileInput = document.getElementById('media-attachment-input');
    const previewContainer = document.getElementById('media-preview-container');
    const previewImg = document.getElementById('media-preview-img');
    const removeMediaBtn = document.getElementById('remove-media-button');

    if (attachBtn && fileInput) {
        attachBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = () => {
                    const base64Data = reader.result.split(',')[1];
                    attachedMedia = {
                        data: base64Data,
                        mimeType: file.type
                    };
                    if (previewImg && previewContainer) {
                        previewImg.src = reader.result;
                        previewContainer.style.display = 'flex';
                    }
                };
                reader.readAsDataURL(file);
            }
        });
    }

    if (removeMediaBtn) {
        removeMediaBtn.addEventListener('click', clearAttachedMedia);
    }

    try {
        const runtimeConfig = await window.electronAPI.getConfig();
        if (runtimeConfig && runtimeConfig.stt && runtimeConfig.stt.enabled === false) {
            if (UIElements.recordButton) UIElements.recordButton.style.display = 'none';
            if (UIElements.stopRecordButton) UIElements.stopRecordButton.style.display = 'none';
        }
    } catch (err) {
        console.error("Could not evaluate live settings for UI display.", err);
    }
    
    window.electronAPI.onBotResponse(({ type, message }) => {
        if (type !== 'bot') {
            return;
        }

        if (typeof message == 'string') {
            if (message == '...') {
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