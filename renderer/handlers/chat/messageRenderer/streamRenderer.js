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
                    thoughtContent.dataset.renderedMarkdown = "true";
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
    const type = envelope.type || "text";
    const content = envelope.content !== undefined ? envelope.content : (envelope.message || "");
    const meta = envelope.meta || {};
    const isDone = Boolean(envelope.isDone || meta.isDone || envelope.isFinal || meta.isFinal);
    const isFinal = Boolean(envelope.isFinal || meta.isFinal);

    // Chỉ dọn dẹp placeholder khi bắt đầu nhận nội dung luồng stream thực sự và không trong hàng đợi segment
    if (chatState.wrappingbubble && !chatState.isProcessingQueue) {
        const isPlaceholder = chatState.wrappingbubble.dataset?.isPlaceholder === "true";
        const textNode = chatState.wrappingbubble.querySelector('.message-text');
        const hasNoText = !textNode || textNode.textContent.trim() === '...';
        if (isPlaceholder && hasNoText && ((!isDone && content && content !== "...") || type === "error" || meta.isError)) {
            chatState.wrappingbubble.remove();
            chatState.wrappingbubble = null;
        }
    }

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

    if (type === "error" || meta.isError) {
        if (chatState.streamUpdateTimeout) {
            clearTimeout(chatState.streamUpdateTimeout);
            chatState.streamUpdateTimeout = null;
        }

        if (chatState.streamingBubble) {
            const bubble = chatState.streamingBubble.querySelector('.chat-bubble');
            const activeMsgText = chatState.streamingBubble.querySelector('.message-text');
            const thoughtContainer = chatState.streamingBubble.querySelector('.thought-container');

            const typingCursor = chatState.streamingBubble.querySelector('.typing-cursor');
            if (typingCursor) {
                typingCursor.classList.remove('typing-cursor');
            }
            chatState.streamingBubble.classList.remove('typing-cursor');

            const finalContent = chatState.streamingBubble._accumulatedText || "";
            const finalThoughts = chatState.streamingBubble._accumulatedThoughts || "";
            const hasThoughtsContent = finalThoughts.trim().length > 0;

            if (!finalContent.trim() && !hasThoughtsContent) {
                chatState.streamingBubble.remove();
            } else {
                const isThoughtInsideBubble = thoughtContainer && bubble && bubble.contains(thoughtContainer);
                const shouldShowBubble = (finalContent.trim().length > 0) || (isThoughtInsideBubble && hasThoughtsContent);
                if (bubble) {
                    bubble.style.display = shouldShowBubble ? 'block' : 'none';
                }

                if (activeMsgText) {
                    if (finalContent.trim()) {
                        activeMsgText.innerHTML = markdownToHTML(finalContent);
                        addCopyButtons(activeMsgText);
                        activeMsgText.style.display = 'block';
                    } else {
                        activeMsgText.style.display = 'none';
                    }
                }

                if (thoughtContainer && hasThoughtsContent) {
                    thoughtContainer.style.display = 'block';
                    thoughtContainer.classList.add('collapsed');
                    const thoughtContent = thoughtContainer.querySelector('.thought-content');
                    if (thoughtContent) {
                        thoughtContent.innerHTML = markdownToHTML(finalThoughts);
                        addCopyButtons(thoughtContent);
                        thoughtContent.dataset.renderedMarkdown = "true";
                    }
                }
            }
            chatState.streamingBubble = null;
        }

        addChatMessage({
            id: envelope.id || `err_${Date.now()}`,
            type: 'error',
            content: content || 'Unknown error occurred.',
            tone: 'serious',
            meta: {
                ...meta,
                isError: true,
                sender: 'bot'
            }
        });
        setStreamingState(false);
        updateTokenEstimate();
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

            const currentThoughts = chatState.streamingBubble._accumulatedThoughts;
            const trimmedContent = content.trim();

            if (trimmedContent) {
                if (currentThoughts === content || currentThoughts.trim() === trimmedContent) {
                    return;
                }
                if (content.startsWith(currentThoughts) && currentThoughts.length > 0) {
                    chatState.streamingBubble._accumulatedThoughts = content;
                    requestStreamRender();
                    return;
                }
                if (
                    (trimmedContent.length > 8 && currentThoughts.endsWith(content)) ||
                    (trimmedContent.length > 15 && currentThoughts.includes(trimmedContent))
                ) {
                    return;
                }
            }

            chatState.streamingBubble._accumulatedThoughts += content;
            requestStreamRender();
        } else {
            if (chatState.streamingBubble) {
                if (envelope.tone === "serious") {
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
                        thoughtContent.dataset.renderedMarkdown = "true";
                    }
                } else {
                    thoughtContainer.style.display = 'none';
                }
            }
        }

        if (completedTextToSpeak) {
            appContext.triggerLive2DEmotion(toneToSpeak);
            (async () => {
                try {
                    const config = (typeof appContext.getConfig === 'function' ? appContext.getConfig() : null)
                        || (window.electronAPI?.getConfig ? await window.electronAPI.getConfig() : null);

                    if (config?.tts?.enabled === true && window.electronAPI?.synthesizeSpeech) {
                        const response = await window.electronAPI.synthesizeSpeech({
                            message: completedTextToSpeak,
                            tone: toneToSpeak
                        });
                        const audioSource = typeof response === 'string'
                            ? response
                            : (response?.success && response?.data ? response.data : (response?.audio || null));
                        if (audioSource) {
                            await playAudio(audioSource);
                        }
                    }
                } catch (err) {
                    console.debug("[streamRenderer] Speech synthesis skipped or failed:", err.message);
                }
            })();
        }

        chatState.streamingBubble = null;
        if (!chatState.isProcessingQueue) {
            chatState.wrappingbubble = null;
        }

        if (isFinal || isDone) {
            setStreamingState(false);
        }
        updateTokenEstimate();
    }
}
