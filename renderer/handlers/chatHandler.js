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
        if (type === 'error') {
            setStreamingState(false);
            if (meta && meta.filename && window.currentActiveFilename && meta.filename !== window.currentActiveFilename) {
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
                if (!chatState.wrappingbubble) {
                    chatState.wrappingbubble = addChatMessage('bot', '...');
                    if (chatState.wrappingbubble) {
                        chatState.wrappingbubble.dataset.isPlaceholder = "true";
                    }
                }
                UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
                return;
            } else {
                message = [{ message }];
            }
        }

        // Xử lý toàn bộ mảng các phân đoạn stream
        if (Array.isArray(message) && message.length > 0 && message[0].isChunk) {
            for (const seg of message) {
                handleStreamingChunk(seg);
            }
            return;
        }

        // Đưa tin nhắn vào hàng đợi xử lý tuần tự để lip-sync hoạt động đồng bộ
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

    // Tải danh sách quá khứ ban đầu
    UIElements.chatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${window.getString('loadingHistory')}</div>`;
    await initHistory();
    
    const firstItem = document.querySelector('.sidebar-history-item');
    if (firstItem) {
        firstItem.click();
    } else {
        const { switchToNewChatScreen } = await import('./chat/chatState.js');
        switchToNewChatScreen();
    }
}