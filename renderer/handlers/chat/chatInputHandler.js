import { appContext } from '../../appContext.js';
import { chatState, setStreamingState } from './chatState.js';
import { UIElements, addChatMessage } from '../uiMng.js';
import { updateAttachmentPreview } from './attachmentManager.js';
import { updateTokenEstimate } from './messageRenderer.js';

export async function handleSend(source = 'chat') {
    if (chatState.isStreaming) {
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
                    cloudUrl: file.previewUrl 
                };
            });

            // Gán turnIndex chính xác cho lượt của User
            const userTurnIdx = appContext.getNextTurnIndex();
            addChatMessage('user', message, null, "", userTurnIdx, attachmentsForUI);

            const attachmentsForPayload = chatState.attachedFiles.map(file => {
                let filePath = file.path;
                if (!filePath && file.rawFile && window.electronAPI && typeof window.electronAPI.getPathForFile === 'function') {
                    filePath = window.electronAPI.getPathForFile(file.rawFile);
                }

                return {
                    type: file.type,
                    name: file.name,
                    mimeType: file.mimeType,
                    path: filePath,
                    data: file.data || null,
                    frames: file.frames || null
                };
            });

            const payload = {
                message: message,
                attachments: attachmentsForPayload
            };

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
            addChatMessage('bot', `[ERROR] ${err.message || err}`);
        }
    }
}

export async function setupInputListeners() {
    if (UIElements.sendButton) {
        UIElements.sendButton.addEventListener('click', () => handleSend('chat'));
    }
    
    if (UIElements.chatInput) {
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

    bindKeyHandler(UIElements.chatInput, 'chat');

    const codingSendBtn = document.getElementById('coding-send-button');
    const codingInput = document.getElementById('coding-chat-input');

    if (codingSendBtn) {
        codingSendBtn.addEventListener('click', () => handleSend('coding'));
    }

    if (codingInput) {
        codingInput.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = this.scrollHeight + 'px';
        });
        bindKeyHandler(codingInput, 'coding');
    }
}