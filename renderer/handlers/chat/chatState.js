import { UIElements } from '../uiMng.js';
import { appContext } from '../../appContext.js';

export const chatState = {
    wrappingbubble: null,
    streamingBubble: null,
    activeSwarmBoxes: {}, // Lưu vết các box UI swarm đang active theo agentKey
    currentAudio: null,
    isRecording: false,
    attachedFiles: [],
    responseQueue: [],
    isProcessingQueue: false,
    lastStreamUpdate: 0,
    streamUpdateTimeout: null,
    isStreaming: false
};

export function setStreamingState(isStreaming) {
    chatState.isStreaming = isStreaming;
    const sendBtn = UIElements.sendButton || document.getElementById('send-button');
    const codingSendBtn = document.getElementById('coding-send-button');

    const targetButtons = [sendBtn, codingSendBtn].filter(Boolean);

    targetButtons.forEach(btn => {
        if (!btn._originalHTML) {
            btn._originalHTML = btn.innerHTML;
        }
        if (isStreaming) {
            btn.disabled = false;
            btn.classList.remove('loading', 'disabled');
            btn.classList.add('btn-stop-streaming');
            btn.innerHTML = '<span class="stop-icon" title="Dừng tạo phản hồi">⏹</span>';
        } else {
            btn.disabled = false;
            btn.classList.remove('btn-stop-streaming', 'disabled', 'loading');
            btn.innerHTML = btn._originalHTML;
        }
    });
}

export function clearChatState() {
    chatState.wrappingbubble = null;
    chatState.streamingBubble = null;
    chatState.activeSwarmBoxes = {};
    
    if (chatState.currentAudio) {
        chatState.currentAudio.pause();
        chatState.currentAudio = null;
    }
    
    if (chatState.streamUpdateTimeout) {
        clearTimeout(chatState.streamUpdateTimeout);
        chatState.streamUpdateTimeout = null;
    }
    
    if (chatState.attachedFiles && chatState.attachedFiles.length > 0) {
        chatState.attachedFiles.forEach(file => {
            if (file.previewUrl) {
                URL.revokeObjectURL(file.previewUrl);
            }
        });
        chatState.attachedFiles = [];
    }
    
    const previewContainer = document.getElementById('media-preview-container');
    if (previewContainer) {
        previewContainer.innerHTML = '';
        previewContainer.style.display = 'none';
    }
    
    chatState.responseQueue = [];
    chatState.isProcessingQueue = false;
    setStreamingState(false);
    appContext.getNextTypeSessionId();
}

export function switchToNewChatScreen() {
    appContext.setActiveFilename(null);
    clearChatState();
    if (UIElements.chatWindow) {
        UIElements.chatWindow.innerHTML = '';
    }
    const titleEl = document.getElementById('active-chat-title');
    if (titleEl) {
        titleEl.textContent = appContext.getString('newChatTitle');
    }
    document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
    const tokenCounter = document.getElementById('token-count');
    if (tokenCounter) tokenCounter.textContent = '0 tokens';
}