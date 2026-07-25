import { UIElements } from '../uiMng.js';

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
    if (sendBtn) {
        if (!sendBtn._originalHTML) {
            sendBtn._originalHTML = sendBtn.innerHTML;
        }
        if (isStreaming) {
            sendBtn.disabled = true;
            sendBtn.classList.add('disabled', 'loading');
            sendBtn.innerHTML = '<span class="loading-spinner">⏳</span>';
        } else {
            sendBtn.disabled = false;
            sendBtn.classList.remove('disabled', 'loading');
            sendBtn.innerHTML = sendBtn._originalHTML;
        }
    }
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
    window.currentTypeSessionId = (window.currentTypeSessionId || 0) + 1;
}

export function switchToNewChatScreen() {
    window.currentActiveFilename = null;
    clearChatState();
    if (UIElements.chatWindow) {
        UIElements.chatWindow.innerHTML = '';
    }
    const titleEl = document.getElementById('active-chat-title');
    if (titleEl) {
        titleEl.textContent = (window.getString && window.getString('newChatTitle')) || 'New Conversation';
    }
    document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
    const tokenCounter = document.getElementById('token-count');
    if (tokenCounter) tokenCounter.textContent = '0 tokens';
}
