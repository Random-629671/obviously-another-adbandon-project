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
        
        const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
        if (activeMsgText && chatState.streamingBubble._accumulatedText !== undefined) {
            if (activeMsgText.textContent === "...") {
                activeMsgText.textContent = "";
            }
            activeMsgText.innerHTML = markdownToHTML(chatState.streamingBubble._accumulatedText);
            if (chatState.streamingBubble._accumulatedText.startsWith("[ERROR]")) {
                chatState.streamingBubble.classList.add('error');
            }
        }
        
        const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');
        if (thoughtContainer && chatState.streamingBubble._accumulatedThoughts !== undefined) {
            if (chatState.streamingBubble._accumulatedThoughts.trim()) {
                thoughtContainer.style.display = 'block';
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

    if (seg.tone === "swarm-step") {
        updateSwarmStreamChunk(seg);
        if (seg.isFinal) {
            setStreamingState(false);
            updateTokenEstimate();
        }
        return;
    }

    if (seg.tone === "mcp-call" || seg.tone === "mcp-result") {
        addChatMessage('bot', seg.message, null, "", null, [], seg.id, null, null, seg.agentKey ? { isSwarmInternal: true, agentKey: seg.agentKey, agentName: seg.agentName } : null);
        return;
    }

    if (!chatState.streamingBubble && (seg.message || seg.isThought)) {
        chatState.streamingBubble = addChatMessage('bot', '');
        chatState.streamingBubble._accumulatedText = "";
        chatState.streamingBubble._accumulatedThoughts = "";
    }

    if (seg.message && seg.message !== "...") {
        if (seg.isThought) {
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
            chatState.streamingBubble._accumulatedThoughts += seg.message;
            requestStreamRender();
        } else {
            if (chatState.streamingBubble) {
                if (seg.tone === "serious" || seg.message.startsWith("[ERROR]")) {
                    chatState.streamingBubble.classList.add('error');
                }
                chatState.streamingBubble._accumulatedText += seg.message;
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

            const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
            if (activeMsgText) {
                const finalContent = chatState.streamingBubble._accumulatedText || "";
                if (!finalContent.trim()) {
                    chatState.streamingBubble.remove();
                } else {
                    activeMsgText.innerHTML = markdownToHTML(finalContent);
                    addCopyButtons(activeMsgText);
                }
            }

            const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');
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
