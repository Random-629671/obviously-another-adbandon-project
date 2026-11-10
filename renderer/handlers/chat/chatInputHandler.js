import { appContext } from '../../appContext.js';
import { chatState, setStreamingState } from './chatState.js';
import { UIElements, addChatMessage } from '../uiMng.js';
import { updateAttachmentPreview } from './attachmentManager.js';
import { updateTokenEstimate } from './messageRenderer.js';

export async function handleStop() {
    try {
        if (window.electronAPI && typeof window.electronAPI.abortRequest === 'function') {
            await window.electronAPI.abortRequest();
        }
    } catch (err) {
        console.error("Lỗi khi gửi yêu cầu dừng phản hồi:", err);
    }
}

export async function handleSend(source = 'chat') {
    if (chatState.isStreaming) {
        await handleStop();
        return;
    }

    const isCodingSource = source === 'coding';
    const codingInput = document.getElementById('coding-chat-input');
    const mainInput = UIElements.chatInput;

    const activeInputEl = isCodingSource ? (codingInput || mainInput) : mainInput;
    const message = activeInputEl ? activeInputEl.value.trim() : '';
    
    if (message || chatState.attachedFiles.length > 0) {
        setStreamingState(true);
        chatState.wrappingbubble = null;
        chatState.streamingBubble = null;
        chatState.activeSwarmBoxes = {};

        try {
            if (!appContext.getActiveFilename()) {
                const res = await window.electronAPI.newChatSession();
                if (res && res.filename) {
                    appContext.setActiveFilename(res.filename);
                    if (!isCodingSource) appContext.setLastNormalFilename(res.filename);
                    const historyHandler = await import('../historyHandler.js');
                    if (historyHandler && historyHandler.initHistory) {
                        await historyHandler.initHistory();
                    }
                }
            }

            const attachmentsForUI = chatState.attachedFiles.map(file => {
                return {
                    type: file.type,
                    name: file.name,
                    mimeType: file.mimeType,
                    previewUrl: file.previewUrl,
                    cloudUrl: file.previewUrl 
                };
            });

            const userTurnIdx = appContext.getNextTurnIndex();
            addChatMessage({
                id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                type: 'text',
                content: message,
                tone: 'neutral',
                meta: {
                    sender: 'user',
                    turnIndex: userTurnIdx,
                    attachments: attachmentsForUI || []
                }
            });

            const attachmentsForPayload = chatState.attachedFiles.map(file => {
                let filePath = file.path;
                if (!filePath && file.rawFile && window.electronAPI && typeof window.electronAPI.getPathForFile === 'function') {
                    filePath = window.electronAPI.getPathForFile(file.rawFile);
                }

                const attParams = {
                    type: file.type,
                    name: file.name,
                    mimeType: file.mimeType || (file.type === 'image' ? 'image/jpeg' : (file.type === 'video' ? 'video/mp4' : 'text/plain')),
                    path: filePath || null,
                    data: file.data || null,
                    previewUrl: file.previewUrl || null,
                    frames: file.frames || null
                };

                if (window.electronAPI && window.electronAPI.contracts && typeof window.electronAPI.contracts.createAttachment === 'function') {
                    return window.electronAPI.contracts.createAttachment(attParams);
                }
                return attParams;
            });

            const reqFactory = window.electronAPI?.contracts?.createSendMessageRequest;
            const payload = reqFactory ? reqFactory({
                text: message,
                attachments: attachmentsForPayload,
                sessionFilename: appContext.getActiveFilename(),
                source: isCodingSource ? 'coding' : 'main'
            }) : {
                text: message,
                attachments: attachmentsForPayload,
                sessionFilename: appContext.getActiveFilename(),
                source: isCodingSource ? 'coding' : 'main',
                meta: {}
            };

            // Gán bí danh message tương thích ngược với các dịch vụ chưa chuyển đổi
            payload.message = payload.text;

            window.electronAPI.sendMessage(payload);
            
            chatState.attachedFiles = [];
            updateAttachmentPreview();
            
            if (activeInputEl) {
                activeInputEl.value = '';
                activeInputEl.style.height = 'auto';
            }
            if (UIElements.chatWindow) {
                UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
            }
            updateTokenEstimate();
        } catch (err) {
            console.error("Error sending message:", err);
            setStreamingState(false);
            addChatMessage({
                id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                type: 'error',
                content: `[ERROR] ${err.message || err}`,
                tone: 'serious',
                meta: {
                    sender: 'bot',
                    isError: true
                }
            });
        }
    }
}

export async function setupInputListeners() {
    if (UIElements.sendButton && !UIElements.sendButton._hasSendListener) {
        UIElements.sendButton._hasSendListener = true;
        UIElements.sendButton.addEventListener('click', () => handleSend('chat'));
    }
    
    if (UIElements.chatInput && !UIElements.chatInput._hasInputResizeListener) {
        UIElements.chatInput._hasInputResizeListener = true;
        UIElements.chatInput.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = this.scrollHeight + 'px';
        });
    }

    const config = await window.electronAPI.getConfig();
    const sendKeybind = config?.sendKeybind || "ctrl_enter";

    const bindKeyHandler = (inputEl, source) => {
        if (!inputEl) return;
        inputEl.addEventListener('keydown', (e) => {
            if (chatState.isStreaming) {
                if (e.key === 'Enter') e.preventDefault();
                return;
            }

            if (sendKeybind === "ctrl_enter") {
                if (e.key === 'Enter' && e.ctrlKey) {
                    e.preventDefault();
                    handleSend(source);
                }
            } else {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend(source);
                }
            }
        });
    };

    if (UIElements.chatInput && !UIElements.chatInput._hasKeybindListener) {
        UIElements.chatInput._hasKeybindListener = true;
        bindKeyHandler(UIElements.chatInput, 'chat');
    }

    // Đăng ký duy nhất bộ lắng nghe Input và Send Button cho Coding Workspace tại đây
    const codingSendBtn = document.getElementById('coding-send-button');
    const codingInput = document.getElementById('coding-chat-input');

    if (codingSendBtn && !codingSendBtn._hasCodingClickListener) {
        codingSendBtn._hasCodingClickListener = true;
        codingSendBtn.addEventListener('click', () => handleSend('coding'));
    }

    if (codingInput && !codingInput._hasCodingInputListener) {
        codingInput._hasCodingInputListener = true;
        codingInput.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = Math.min(this.scrollHeight, 150) + 'px';
        });
        bindKeyHandler(codingInput, 'coding');
    }
}