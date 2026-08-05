import { chatState, setStreamingState } from '../chatState.js';
import { UIElements, addChatMessage, markdownToHTML, addCopyButtons, updateSwarmStreamChunk } from '../../uiMng.js';
import { updateTokenEstimate } from './typeAndAudio.js';

export function requestStreamRender() {
    if (chatState.streamUpdateTimeout) return;
    
    const now = Date.now();
    const interval = window.projectConstants?.typing?.streamRenderIntervalMs;
    const renderDelay = Math.max(0, interval - (now - chatState.lastStreamUpdate)); 
    
    chatState.streamUpdateTimeout = setTimeout(() => {
        chatState.streamUpdateTimeout = null;
        chatState.lastStreamUpdate = Date.now();
        
        if (!chatState.streamingBubble) return;
        
        const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
        let hasContent = false;
        let hasNormalContent = false;
        
        const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
        if (activeMsgText && chatState.streamingBubble._accumulatedText !== undefined) {
            if (activeMsgText.textContent === "...") {
                activeMsgText.textContent = "";
            }
            const currentText = chatState.streamingBubble._accumulatedText;
            if (currentText.trim()) {
                activeMsgText.innerHTML = markdownToHTML(currentText);
                activeMsgText.style.display = 'block';
                hasContent = true;
                hasNormalContent = true;
            } else {
                activeMsgText.style.display = 'none'; // Ẩn phần văn bản khi chưa có nội dung để tránh hiển thị bong bóng trống
            }
        }
        
        const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');
        if (thoughtContainer && chatState.streamingBubble._accumulatedThoughts !== undefined) {
            if (chatState.streamingBubble._accumulatedThoughts.trim()) {
                thoughtContainer.style.display = 'block';
                hasContent = true;
                const headerEl = thoughtContainer.querySelector('.thought-header');
                if (headerEl && !headerEl.textContent) {
                    headerEl.textContent = window.getString('thinkingProcess') || 'THINKING PROCESS';
                }
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(chatState.streamingBubble._accumulatedThoughts);
                }
            }
        }
        
        // Cập nhật hiển thị của bong bóng chat dựa trên việc có nội dung (text hoặc thoughts) hay chưa
        if (bubble) {
            const isThoughtInsideBubble = thoughtContainer && bubble.contains(thoughtContainer);
            const shouldShowBubble = hasNormalContent || (isThoughtInsideBubble && chatState.streamingBubble._accumulatedThoughts?.trim());
            bubble.style.display = shouldShowBubble ? 'block' : 'none';
        }
        
        const chatWindow = UIElements.chatWindow;
        if (chatWindow) {
            const isNearBottom = chatWindow.scrollHeight - chatWindow.scrollTop - chatWindow.clientHeight < 150;
            if (isNearBottom) {
                chatWindow.scrollTop = chatWindow.scrollHeight;
            }
        }
    }, renderDelay);
}

export function handleStreamingChunk(seg) {
    if (chatState.wrappingbubble) {
        const textNode = chatState.wrappingbubble.querySelector('.message-text');
        const isPlaceholder = chatState.wrappingbubble.dataset?.isPlaceholder === "true";
        if (!textNode || textNode.textContent.trim() === '...' || isPlaceholder) {
            chatState.wrappingbubble.remove();
            chatState.wrappingbubble = null;
        }
    }

    if (seg.type === "swarm_step") {
        updateSwarmStreamChunk(seg);
        if (seg.isFinal) {
            setStreamingState(false);
            updateTokenEstimate();
        }
        return;
    }

    if (seg.type === "tool_call" || seg.type === "tool_result") {
        addChatMessage('bot', seg);
        return;
    }

    const hasMessage = seg.content && seg.content !== "...";
    if (!chatState.streamingBubble && (hasMessage || seg.type === "thought")) {
        chatState.streamingBubble = addChatMessage('bot', { type: "text", content: "" });
        chatState.streamingBubble._accumulatedText = "";
        chatState.streamingBubble._accumulatedThoughts = "";
        
        // Mặc định ẩn message-text của bong bóng mới tạo khi bắt đầu stream
        const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
        if (activeMsgText) {
            activeMsgText.style.display = 'none';
        }
        
        // Mặc định ẩn luôn chat-bubble để tránh hiển thị một bong bóng xám trống rỗng khi chưa có text/thoughts
        const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
        if (bubble) {
            bubble.style.display = 'none';
        }
    }

    if (seg.content && seg.content !== "...") {
        if (seg.type === "thought") {
            let thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');
            if (thoughtContainer) {
                thoughtContainer.style.display = 'block';
                const headerEl = thoughtContainer.querySelector('.thought-header');
                if (headerEl && !headerEl.textContent) {
                    headerEl.textContent = window.getString('thinkingProcess') || 'THINKING PROCESS';
                }
            }
            if (!chatState.streamingBubble._accumulatedThoughts) {
                chatState.streamingBubble._accumulatedThoughts = "";
            }
            chatState.streamingBubble._accumulatedThoughts += seg.content;
            requestStreamRender();
        } else {
            if (chatState.streamingBubble) {
                if (seg.type === "error") {
                    chatState.streamingBubble.classList.add('error');
                } else if (seg.type === "warning") {
                    chatState.streamingBubble.classList.add('warning');
                } else if (seg.type === "info") {
                    chatState.streamingBubble.classList.add('info');
                }
                chatState.streamingBubble._accumulatedText += seg.content;
                requestStreamRender();
            }
        }
    }

    if (seg.isDone) {
        if (chatState.streamUpdateTimeout) {
            clearTimeout(chatState.streamUpdateTimeout);
            chatState.streamUpdateTimeout = null;
        }

        if (chatState.streamingBubble) {
            const timeSpan = chatState.streamingBubble.querySelector('.time');
            if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();

            const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
            const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
            const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');

            if (activeMsgText) {
                const finalContent = chatState.streamingBubble._accumulatedText || "";
                const hasThoughtsContent = chatState.streamingBubble._accumulatedThoughts && chatState.streamingBubble._accumulatedThoughts.trim().length > 0;
                
                // Chỉ xóa bong bóng nếu cả nội dung văn bản và nội dung suy nghĩ đều rỗng
                if (!finalContent.trim() && !hasThoughtsContent) {
                    chatState.streamingBubble.remove();
                } else {
                    const isThoughtInsideBubble = thoughtContainer && bubble && bubble.contains(thoughtContainer);
                    const shouldShowBubble = (finalContent.trim().length > 0) || (isThoughtInsideBubble && hasThoughtsContent);
                    if (bubble) bubble.style.display = shouldShowBubble ? 'block' : 'none'; // Đảm bảo hiển thị bong bóng rõ ràng chỉ khi cần thiết
                    
                    if (finalContent.trim()) {
                        activeMsgText.innerHTML = markdownToHTML(finalContent);
                        addCopyButtons(activeMsgText);
                        activeMsgText.style.display = 'block';
                    } else {
                        activeMsgText.style.display = 'none';
                    }
                }
            }

            if (thoughtContainer) {
                if (chatState.streamingBubble._accumulatedThoughts && chatState.streamingBubble._accumulatedThoughts.trim()) {
                    thoughtContainer.style.display = 'block';
                    thoughtContainer.classList.add('collapsed');
                    const headerEl = thoughtContainer.querySelector('.thought-header');
                    if (headerEl) {
                        headerEl.textContent = window.getString('thinkingProcess') || 'THINKING PROCESS';
                    }
                    const thoughtContent = thoughtContainer.querySelector('.thought-content');
                    if (thoughtContent) {
                        thoughtContent.innerHTML = markdownToHTML(chatState.streamingBubble._accumulatedThoughts);
                        addCopyButtons(thoughtContent);
                    }
                } else {
                    thoughtContainer.style.display = 'none';
                }
            }
        }
        chatState.streamingBubble = null;
        if (seg.isFinal) {
            setStreamingState(false);
        }
        updateTokenEstimate();
    }
}