import { chatState, setStreamingState } from '../chatState.js';
import { UIElements, addChatMessage, markdownToHTML, addCopyButtons, updateSwarmStreamChunk } from '../../uiMng.js';
import { updateTokenEstimate, playAudio } from './typeAndAudio.js';
import { appContext, getString } from '../../../appContext.js';

export function requestStreamRender() {
    if (chatState.streamUpdateTimeout) return;
    
    const now = Date.now();
    const constants = appContext.getProjectConstants();
    const interval = constants?.typing?.streamRenderIntervalMs || 30;
    const renderDelay = Math.max(0, interval - (now - chatState.lastStreamUpdate)); 
    
    chatState.streamUpdateTimeout = setTimeout(() => {
        chatState.streamUpdateTimeout = null;
        chatState.lastStreamUpdate = Date.now();
        
        if (!chatState.streamingBubble) return;
        
        const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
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
                hasNormalContent = true;
            } else {
                activeMsgText.style.display = 'none';
            }
        }
        
        const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');
        if (thoughtContainer && chatState.streamingBubble._accumulatedThoughts !== undefined) {
            if (chatState.streamingBubble._accumulatedThoughts.trim()) {
                thoughtContainer.style.display = 'block';
                const headerEl = thoughtContainer.querySelector('.thought-header');
                if (headerEl && !headerEl.textContent) {
                    headerEl.textContent = getString('thinkingProcess');
                }
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(chatState.streamingBubble._accumulatedThoughts);
                }
            }
        }
        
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

export function resetStreamRenderer() {
    if (chatState.streamUpdateTimeout) {
        clearTimeout(chatState.streamUpdateTimeout);
        chatState.streamUpdateTimeout = null;
    }
    chatState.streamingBubble = null;
    chatState.wrappingbubble = null;
}

export function handleStreamingChunk(envelope) {
    if (chatState.wrappingbubble) {
        const textNode = chatState.wrappingbubble.querySelector('.message-text');
        const isPlaceholder = chatState.wrappingbubble.dataset?.isPlaceholder === "true";
        if (!textNode || textNode.textContent.trim() === '...' || isPlaceholder) {
            chatState.wrappingbubble.remove();
            chatState.wrappingbubble = null;
        }
    }

    const type = envelope.type || "text";
    const content = envelope.content !== undefined ? envelope.content : (envelope.message || "");
    const meta = envelope.meta || {};

    if (type === "swarm_step") {
        updateSwarmStreamChunk(envelope);
        if (meta.isFinal || envelope.isFinal) {
            setStreamingState(false);
            updateTokenEstimate();
        }
        return;
    }

    if (type === "tool_call" || type === "tool_result") {
        addChatMessage(envelope);
        return;
    }

    const hasMessage = content && content !== "...";
    if (!chatState.streamingBubble && (hasMessage || type === "thought")) {
        chatState.streamingBubble = addChatMessage({
            id: `stream_${Date.now()}`,
            type: "text",
            content: "",
            tone: envelope.tone || "neutral",
            meta: {
                sender: "bot",
                agentKey: meta.agentKey,
                agentName: meta.agentName
            }
        });
        chatState.streamingBubble._accumulatedText = "";
        chatState.streamingBubble._accumulatedThoughts = "";
        
        const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
        if (activeMsgText) {
            activeMsgText.style.display = 'none';
        }
        
        const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
        if (bubble) {
            bubble.style.display = 'none';
        }
    }

    if (content && content !== "...") {
        if (type === "thought") {
            let thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');
            if (thoughtContainer) {
                thoughtContainer.style.display = 'block';
                const headerEl = thoughtContainer.querySelector('.thought-header');
                if (headerEl && !headerEl.textContent) {
                    headerEl.textContent = getString('thinkingProcess');
                }
            }
            if (!chatState.streamingBubble._accumulatedThoughts) {
                chatState.streamingBubble._accumulatedThoughts = "";
            }
            chatState.streamingBubble._accumulatedThoughts += content;
            requestStreamRender();
        } else {
            if (chatState.streamingBubble) {
                if (type === "error" || meta.isError || envelope.tone === "serious") {
                    chatState.streamingBubble.classList.add('error');
                } else if (type === "warning") {
                    chatState.streamingBubble.classList.add('warning');
                } else if (type === "status") {
                    chatState.streamingBubble.classList.add('info');
                }
                chatState.streamingBubble._accumulatedText += content;
                requestStreamRender();
            }
        }
    }

    const isDone = Boolean(envelope.isDone || meta.isDone || envelope.isFinal || meta.isFinal);
    const isFinal = Boolean(envelope.isFinal || meta.isFinal);

    if (isDone) {
        if (chatState.streamUpdateTimeout) {
            clearTimeout(chatState.streamUpdateTimeout);
            chatState.streamUpdateTimeout = null;
        }

        let completedTextToSpeak = "";
        const toneToSpeak = envelope.tone || meta.tone || "neutral";

        if (chatState.streamingBubble) {
            const timeSpan = chatState.streamingBubble.querySelector('.time');
            if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();

            const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
            const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
            const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');

            const typingCursor = chatState.streamingBubble.querySelector('.typing-cursor');
            if (typingCursor) {
                typingCursor.classList.remove('typing-cursor');
            }
            chatState.streamingBubble.classList.remove('typing-cursor');

            if (activeMsgText) {
                const finalContent = chatState.streamingBubble._accumulatedText || "";
                const hasThoughtsContent = chatState.streamingBubble._accumulatedThoughts && chatState.streamingBubble._accumulatedThoughts.trim().length > 0;
                
                if (!finalContent.trim() && !hasThoughtsContent) {
                    chatState.streamingBubble.remove();
                } else {
                    const isThoughtInsideBubble = thoughtContainer && bubble && bubble.contains(thoughtContainer);
                    const shouldShowBubble = (finalContent.trim().length > 0) || (isThoughtInsideBubble && hasThoughtsContent);
                    if (bubble) bubble.style.display = shouldShowBubble ? 'block' : 'none';
                    
                    if (finalContent.trim()) {
                        completedTextToSpeak = finalContent.trim();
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
                        headerEl.textContent = getString('thinkingProcess');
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

        if (completedTextToSpeak) {
            appContext.triggerLive2DEmotion(toneToSpeak);
            if (window.electronAPI?.synthesizeSpeech) {
                window.electronAPI.synthesizeSpeech({ message: completedTextToSpeak, tone: toneToSpeak })
                    .then(async (response) => {
                        const audioSource = typeof response === 'string'
                            ? response
                            : (response?.success && response?.data ? response.data : (response?.audio || null));
                        if (audioSource) {
                            await playAudio(audioSource);
                        }
                    })
                    .catch((err) => {
                        console.debug("[streamRenderer] Speech synthesis skipped or failed:", err.message);
                    });
            }
        }

        chatState.streamingBubble = null;
        chatState.wrappingbubble = null;

        if (isFinal) {
            setStreamingState(false);
        }
        updateTokenEstimate();
    }
}