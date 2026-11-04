// @ts-check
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

/**
 * Xử lý thông báo lỗi từ Main Process gửi về UI.
 * @param {any} rawMessage
 * @param {Record<string, any>} [meta]
 */
function handleBotError(rawMessage, meta) {
    const activeFilename = appContext.getActiveFilename();
    if (meta?.filename && activeFilename && meta.filename !== activeFilename) {
        return;
    }

    setStreamingState(false);

    if (chatState.wrappingbubble) {
        chatState.wrappingbubble.remove();
        chatState.wrappingbubble = null;
    }
    if (chatState.streamingBubble) {
        chatState.streamingBubble.remove();
        chatState.streamingBubble = null;
    }

    const errorText = typeof rawMessage === 'string'
        ? rawMessage
        : (rawMessage?.content || rawMessage?.message || 'Unknown error');

    addChatMessage({
        id: `err_${Date.now()}`,
        type: 'error',
        content: errorText,
        tone: 'serious',
        meta: { isError: true, sender: 'bot' }
    });
}

/**
 * Hiển thị bong bóng giữ chỗ khi bot đang suy nghĩ hoặc chuẩn bị stream.
 */
function handlePlaceholderIndicator() {
    if (!chatState.wrappingbubble) {
        chatState.wrappingbubble = addChatMessage({
            id: `wrap_${Date.now()}`,
            type: 'text',
            content: '...',
            tone: 'neutral',
            meta: { isPlaceholder: true, sender: 'bot' }
        });
        if (chatState.wrappingbubble) {
            chatState.wrappingbubble.dataset.isPlaceholder = "true";
        }
    }
    if (UIElements.chatWindow) {
        UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
    }
}

/**
 * Điều hướng mảng stream chunks về bộ kết xuất stream chunk.
 * @param {Array<any>} chunks
 */
function handleStreamingChunks(chunks) {
    for (const chunk of chunks) {
        handleStreamingChunk(chunk);
    }
}

/**
 * Đẩy mảng segments hoàn chỉnh vào hàng đợi và kích hoạt vòng lặp xử lý.
 * @param {Array<any>} segments
 */
function enqueueSegmentBatch(segments) {
    chatState.responseQueue.push(segments);

    if (!chatState.isProcessingQueue) {
        chatState.isProcessingQueue = true;
        (async () => {
            try {
                while (chatState.responseQueue.length > 0) {
                    const nextBatch = chatState.responseQueue.shift();
                    try {
                        await processSegment(nextBatch);
                    } catch (err) {
                        console.error("[chatHandler] Error processing segment queue:", err);
                    }
                }
            } finally {
                chatState.isProcessingQueue = false;
                setStreamingState(false);
            }
        })();
    }
}

export async function initChat() {
    UIElements.recordButton = /** @type {HTMLElement|null} */ (document.getElementById('record-button'));
    UIElements.stopRecordButton = /** @type {HTMLElement|null} */ (document.getElementById('stop-record-button'));

    setupInputListeners();
    setupChatActions();
    initDragAndDrop();

    const config = await window.electronAPI.getConfig();
    const codingModeBadge = document.getElementById('coding-mode-badge');
    if (codingModeBadge) {
        codingModeBadge.style.display = config.coding_mode_active ? 'inline-block' : 'none';
    }

    const fileInput = /** @type {HTMLInputElement|null} */ (document.getElementById('media-attachment-input'));
    const attachBtn = document.getElementById('attach-media-button');

    if (attachBtn && fileInput) {
        attachBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async (e) => {
            const target = /** @type {HTMLInputElement} */ (e.target);
            const files = target.files;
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
            handleBotError(message, meta);
            return;
        }

        if (type !== 'bot') {
            return;
        }

        if (meta?.filename && activeFilename && meta.filename !== activeFilename) {
            return;
        }

        if (typeof message === 'string' && message === '...') {
            handlePlaceholderIndicator();
            return;
        }

        const isStreamChunkBatch = Array.isArray(message) && message.length > 0 && Boolean(message[0]?.isChunk || message[0]?.meta?.isChunk);
        if (isStreamChunkBatch) {
            handleStreamingChunks(message);
            return;
        }

        /** @type {Array<any>} */
        const segmentBatch = typeof message === 'string'
            ? [{
                id: `msg_${Date.now()}`,
                type: 'text',
                content: message,
                tone: 'neutral',
                meta: { sender: 'bot' }
            }]
            : (Array.isArray(message) ? message : [message]);

        enqueueSegmentBatch(segmentBatch);
    });

    // Tải danh sách lịch sử ban đầu
    if (UIElements.chatWindow) {
        UIElements.chatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${getString('loadingHistory')}</div>`;
    }
    await initHistory();
    
    const firstItem = /** @type {HTMLElement|null} */ (document.querySelector('.sidebar-history-item'));
    if (firstItem) {
        firstItem.click();
    } else {
        const { switchToNewChatScreen } = await import('./chat/chatState.js');
        switchToNewChatScreen();
    }
}