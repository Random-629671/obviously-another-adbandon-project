import { chatState, setStreamingState } from './chatState.js';
import { UIElements, addChatMessage } from '../uiMng.js';
import { updateAttachmentPreview } from './attachmentManager.js';
import { updateTokenEstimate } from './messageRenderer.js';

export async function handleSend() {
    if (chatState.isStreaming) {
        return; // Chặn gửi tin nhắn khi đang streaming
    }

    const message = UIElements.chatInput.value.trim();
    
    if (message || chatState.attachedFiles.length > 0) {
        setStreamingState(true);
        chatState.wrappingbubble = null;
        chatState.streamingBubble = null;
        chatState.activeSwarmBoxes = {};

        try {
            // Khởi tạo phiên trò chuyện trên đĩa cứng lười (On-demand Lazy Session Creation)
            if (!window.currentActiveFilename) {
                const res = await window.electronAPI.newChatSession();
                if (res && res.filename) {
                    window.currentActiveFilename = res.filename;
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

            addChatMessage('user', message, null, "", null, attachmentsForUI);

            const attachmentsForPayload = chatState.attachedFiles.map(file => {
                return {
                    type: file.type,
                    name: file.name,
                    mimeType: file.mimeType,
                    path: file.path,
                    data: file.data || null,
                    frames: file.frames || null
                };
            });

            let payload = {
                message: message,
                attachments: attachmentsForPayload
            };

            window.electronAPI.sendMessage(payload);
            
            chatState.attachedFiles = [];
            updateAttachmentPreview();
            
            UIElements.chatInput.value = '';
            UIElements.chatInput.style.height = 'auto';
            UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
            updateTokenEstimate();
        } catch (err) {
            console.error("Error sending message:", err);
            setStreamingState(false);
            addChatMessage('bot', `[ERROR] ${err.message || err}`);
        }
    }
}

export async function setupInputListeners() {
    UIElements.sendButton.addEventListener('click', handleSend);
    
    UIElements.chatInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = this.scrollHeight + 'px';
    });

    const config = await window.electronAPI.getConfig();
    const sendKeybind = config.sendKeybind || "ctrl_enter";

    UIElements.chatInput.addEventListener('keydown', (e) => {
        if (chatState.isStreaming) {
            if (e.key === 'Enter') e.preventDefault();
            return;
        }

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
}
