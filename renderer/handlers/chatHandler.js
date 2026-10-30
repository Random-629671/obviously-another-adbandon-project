import { appContext, getString } from '../appContext.js';
import { chatState, clearChatState, setStreamingState } from './chat/chatState.js';
import { handleStreamingChunk, loadSessionToChat, processSegment } from './chat/messageRenderer.js';
import { initDragAndDrop, handleFileAttachment, updateAttachmentPreview } from './chat/attachmentManager.js';
import { setupInputListeners } from './chat/chatInputHandler.js';
import { setupChatActions } from './chat/sessionNavigation.js';
import { initHistory } from './historyHandler.js';
import { UIElements, addChatMessage } from './uiMng.js';

export { loadSessionToChat };

export function clearChatQueue() {
    clearChatState();
}

export async function initChat() {
    UIElements.recordButton = document.getElementById('record-button');
    UIElements.stopRecordButton = document.getElementById('stop-record-button');

    setupInputListeners();
    setupChatActions();
    initDragAndDrop();

    // Lắng nghe thêm Input và Send Button của Coding Mode
    const codingInput = document.getElementById('coding-chat-input');
    const codingSendBtn = document.getElementById('coding-send-button');
    if (codingSendBtn && !codingSendBtn._hasCodingListener) {
        codingSendBtn._hasCodingListener = true;
        const triggerSendCoding = () => {
            const val = codingInput ? codingInput.value.trim() : '';
            if (val && appContext.sendMessageCore) {
                appContext.sendMessageCore(val);
                if (codingInput) codingInput.value = '';
            } else if (val) {
                const mainInput = document.getElementById('chat-input');
                const mainSend = document.getElementById('send-button');
                if (mainInput && mainSend) {
                    mainInput.value = val;
                    mainSend.click();
                    if (codingInput) codingInput.value = '';
                }
            }
        };

        codingSendBtn.addEventListener('click', triggerSendCoding);
        if (codingInput) {
            codingInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    triggerSendCoding();
                }
            });
        }
    }

    const config = await window.electronAPI.getConfig();
    const codingModeBadge = document.getElementById('coding-mode-badge');
    if (codingModeBadge) {
        codingModeBadge.style.display = config.coding_mode_active ? 'inline-block' : 'none';
    }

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

    // Lắng nghe sự kiện truyền phát thời gian thực từ Main Process gửi về Renderer
    window.electronAPI.onBotResponse(({ type, message, meta }) => {
        const activeFilename = appContext.getActiveFilename();

        if (type === 'error') {
            setStreamingState(false);
            if (meta && meta.filename && activeFilename && meta.filename !== activeFilename) {
                return;
            }
            if (chatState.wrappingbubble) {
                chatState.wrappingbubble.remove();
                chatState.wrappingbubble = null;
            }
            if (chatState.streamingBubble) {
                chatState.streamingBubble.remove();
                chatState.streamingBubble = null;
            }
            addChatMessage('bot', `[ERROR] ${message}`, null, "", null, [], null, null, null, { isError: true, type: 'error' });
            return;
        }

        if (type !== 'bot') return;

        if (meta && meta.filename && activeFilename && meta.filename !== activeFilename) {
            return;
        }

        if (typeof message === 'string') {
            if (message === '...') {
                if (!chatState.wrappingbubble) {
                    chatState.wrappingbubble = addChatMessage('bot', '...');
                    if (chatState.wrappingbubble) {
                        chatState.wrappingbubble.dataset.isPlaceholder = "true";
                    }
                }
                if (UIElements.chatWindow) UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
                return;
            } else {
                message = [{ message }];
            }
        }

        if (Array.isArray(message) && message.length > 0 && message[0].isChunk) {
            for (const seg of message) {
                handleStreamingChunk(seg);
            }
            return;
        }

        chatState.responseQueue.push(message);
        if (!chatState.isProcessingQueue) {
            chatState.isProcessingQueue = true;
            (async () => {
                try {
                    while (chatState.responseQueue.length > 0) {
                        const nextMsg = chatState.responseQueue.shift();
                        try {
                            await processSegment(nextMsg);
                        } catch (err) {
                            console.error("Error processing segment queue:", err);
                        }
                    }
                } finally {
                    chatState.isProcessingQueue = false;
                    setStreamingState(false);
                }
            })();
        }
    });

    // Tải danh sách lịch sử ban đầu
    if (UIElements.chatWindow) {
        UIElements.chatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${getString('loadingHistory')}</div>`;
    }
    await initHistory();
    
    const firstItem = document.querySelector('.sidebar-history-item');
    if (firstItem) {
        firstItem.click();
    } else {
        const { switchToNewChatScreen } = await import('./chat/chatState.js');
        switchToNewChatScreen();
    }
}