// @ts-check
import { appContext, getString } from '../appContext.js';
import { chatState, clearChatState, setStreamingState } from './chat/chatState.js';
import { handleStreamingChunk, loadSessionToChat, processSegment } from './chat/messageRenderer.js';
import { initDragAndDrop, handleFileAttachment, updateAttachmentPreview } from './chat/attachmentManager.js';
import { setupInputListeners } from './chat/chatInputHandler.js';
import { setupChatActions } from './chat/sessionNavigation.js';
import { initHistory } from './historyHandler.js';
import { UIElements, addChatMessage, markdownToHTML, addCopyButtons } from './uiMng.js';
import { updateTokenEstimate } from './chat/messageRenderer/typeAndAudio.js';

export { loadSessionToChat };

export function clearChatQueue() {
    clearChatState();
}

/**
 * Xử lý thông báo lỗi từ Main Process gửi về UI, bảo toàn nội dung đã stream thành công.
 * @param {any} rawMessage
 * @param {Record<string, any>} [meta]
 */
function handleBotError(rawMessage, meta) {
    const activeFilename = appContext.getActiveFilename();
    if (meta?.filename && activeFilename && meta.filename !== activeFilename) {
        console.warn(`[chatHandler] Nhận bot error cho phiên '${meta.filename}' (phiên đang mở: '${activeFilename}'):`, rawMessage);
        return;
    }

    setStreamingState(false);

    if (chatState.wrappingbubble && !chatState.isProcessingQueue) {
        // @ts-ignore
        chatState.wrappingbubble.remove();
        chatState.wrappingbubble = null;
    }
    if (chatState.streamingBubble) {
        // @ts-ignore
        const accumulatedText = chatState.streamingBubble._accumulatedText || '';
        // @ts-ignore
        const textNode = chatState.streamingBubble.querySelector('.message-text');
        if (!accumulatedText.trim() && (!textNode || textNode.textContent.trim() === '...')) {
            // @ts-ignore
            chatState.streamingBubble.remove();
        } else if (textNode && accumulatedText.trim()) {
            textNode.innerHTML = markdownToHTML(accumulatedText);
            addCopyButtons(textNode);
            textNode.style.display = 'block';
        }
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
        // @ts-ignore
        chatState.wrappingbubble = addChatMessage({
            id: `wrap_${Date.now()}`,
            type: 'text',
            content: '...',
            tone: 'neutral',
            meta: { isPlaceholder: true, sender: 'bot' }
        });
        if (chatState.wrappingbubble) {
            // @ts-ignore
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
    // @ts-ignore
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
                updateTokenEstimate();
            }
        })();
    }
}

export async function initChat() {
    // @ts-ignore
    UIElements.recordButton = /** @type {HTMLElement|null} */ (document.getElementById('record-button'));
    // @ts-ignore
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
    window.electronAPI.onBotResponse(({ type, message, meta = {} }) => {
        const activeFilename = appContext.getActiveFilename();

        if (type === 'error') {
            handleBotError(message, meta);
            return;
        }

        const isBotTarget = type === 'bot' || type === 'text' || meta?.sender === 'bot';
        if (!isBotTarget) {
            return;
        }

        if (meta?.filename && activeFilename && meta.filename !== activeFilename) {
            console.warn(`[chatHandler] Nhận phản hồi cho phiên '${meta.filename}' trong khi giao diện đang mở '${activeFilename}'.`);
            const placeholderEl = /** @type {any} */ (chatState.wrappingbubble);
            if (placeholderEl && placeholderEl.dataset?.isPlaceholder === "true") {
                placeholderEl.remove();
                chatState.wrappingbubble = null;
                setStreamingState(false);
            }
            return;
        }

        const isPlaceholder = (typeof message === 'string' && message === '...') || Boolean(meta?.isPlaceholder);
        if (isPlaceholder) {
            handlePlaceholderIndicator();
            return;
        }

        const env = Array.isArray(message) ? message[0] : message;

        const isErrorEnvelope = Boolean(
            env &&
            typeof env === 'object' &&
            (env.type === 'error' || env.meta?.isError)
        );

        if (isErrorEnvelope) {
            handleStreamingChunk({
                ...env,
                type: 'error',
                isDone: true,
                isFinal: true,
                meta: {
                    ...(env.meta || {}),
                    ...(meta || {}),
                    isError: true,
                    sender: 'bot'
                }
            });
            return;
        }

        const hasDoneFlag = Boolean(
            meta?.isDone ||
            meta?.isFinal ||
            env?.isDone ||
            env?.isFinal ||
            env?.meta?.isDone ||
            env?.meta?.isFinal
        );

        const isStreamChunkBatch = Array.isArray(message) && message.length > 0 && message.some(m => Boolean(m?.isChunk || m?.meta?.isChunk));
        const isSingleStreamChunk = typeof env === 'object' && env !== null && Boolean(env?.isChunk || env?.meta?.isChunk);

        if (isStreamChunkBatch) {
            handleStreamingChunks(message);
            if (hasDoneFlag && !message.some(m => Boolean(m?.isDone || m?.meta?.isDone || m?.isFinal || m?.meta?.isFinal))) {
                handleStreamingChunk({
                    id: `chunk_done_${Date.now()}`,
                    type: 'text',
                    content: '',
                    isDone: true,
                    isFinal: Boolean(meta?.isFinal || env?.isFinal || env?.meta?.isFinal),
                    meta: { ...(env?.meta || {}), ...(meta || {}), isDone: true, sender: 'bot' }
                });
            }
            return;
        }

        // Nếu là chunk stream thực sự HOẶC có luồng stream đang mở cần finalize
        if (isSingleStreamChunk || (hasDoneFlag && chatState.streamingBubble)) {
            const chunkPayload = (typeof env === 'object' && env !== null)
                ? {
                    ...env,
                    isDone: hasDoneFlag ? true : Boolean(env.isDone),
                    isFinal: Boolean(env.isFinal || meta?.isFinal || env?.meta?.isFinal),
                    meta: {
                        ...(env.meta || {}),
                        ...(meta || {}),
                        ...(hasDoneFlag ? { isDone: true } : {}),
                        sender: 'bot'
                    }
                }
                : {
                    id: `chunk_${Date.now()}`,
                    type: 'text',
                    content: typeof message === 'string' ? message : '',
                    isDone: hasDoneFlag,
                    isFinal: Boolean(meta?.isFinal),
                    meta: { ...meta, ...(hasDoneFlag ? { isDone: true } : {}), sender: 'bot' }
                };
            handleStreamingChunk(chunkPayload);
            return;
        }

        // Nếu envelope chỉ mang cờ hoàn tất nhưng không có streamingBubble và hàng đợi đang xử lý
        if (hasDoneFlag && (!env?.content || env?.content === '') && chatState.isProcessingQueue) {
            return;
        }

        /** @type {Array<any>} */
        const segmentBatch = typeof message === 'string'
            ? [{
                id: `msg_${Date.now()}`,
                type: 'text',
                content: message,
                tone: 'neutral',
                meta: { sender: 'bot', ...meta }
            }]
            : (Array.isArray(message) ? message : [message]);

        enqueueSegmentBatch(segmentBatch);
    });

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
