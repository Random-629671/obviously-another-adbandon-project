import { chatState } from '../chatState.js';
import { UIElements, markdownToHTML, addCopyButtons, addChatMessage } from '../../uiMng.js';
import { appContext } from '../../../appContext.js';
import { createThoughtBubble } from '../../ui/bubble/index.js';

export async function updateTokenEstimate() {
    if (window.electronAPI?.getActiveSessionTokenCount) {
        try {
            const tokens = await window.electronAPI.getActiveSessionTokenCount();
            const tokenCounter = document.getElementById('token-count');
            if (tokenCounter) {
                tokenCounter.textContent = `${tokens} tokens`;
            }
        } catch (err) {
            console.debug("[typeAndAudio] Failed to update token count:", err.message);
        }
    }
}

export function typeMessage(text, isFirstSegment) {
    const expectedSessionId = appContext.getTypeSessionId();
    const constants = appContext.getProjectConstants();
    const typeSpeed = constants?.typing?.speed || 16;
    const whitespaceDelay = constants?.typing?.whitespaceDelay || 5;
    const multiplier = constants?.typing?.speedMultiplier || 1.2;

    return new Promise(resolve => {
        if (!chatState.wrappingbubble) {
            chatState.wrappingbubble = addChatMessage({
                type: 'text',
                content: '',
                meta: { sender: 'bot' }
            });
        }

        if (chatState.wrappingbubble) {
            chatState.wrappingbubble.dataset.isPlaceholder = "false";
            if (chatState.wrappingbubble._accumulatedText === undefined) {
                chatState.wrappingbubble._accumulatedText = "";
            }
        }

        const activeMsgText = chatState.wrappingbubble?.querySelector('.message-text')
            || (chatState.wrappingbubble?.classList?.contains('message-text') ? chatState.wrappingbubble : null);

        if (!activeMsgText) {
            resolve();
            return;
        }

        if (typeof text === 'string' && text.trim().length > 0) {
            const parentBubble = chatState.wrappingbubble?.querySelector('.chat-bubble');
            if (parentBubble && parentBubble.style.display === 'none') {
                parentBubble.style.display = 'block';
            }
            if (activeMsgText.style.display === 'none') {
                activeMsgText.style.display = 'block';
            }
        }

        if (isFirstSegment) {
            chatState.wrappingbubble._accumulatedText = "";
            const thoughtContainer = chatState.wrappingbubble.querySelector('.thought-container');
            if (thoughtContainer && !thoughtContainer.classList.contains('collapsed')) {
                thoughtContainer.classList.add('collapsed');
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent || "");
                    addCopyButtons(thoughtContent);
                }
            }
        }

        const words = text.split(/(\s+)/);
        let wordIndex = 0;
        let lastRenderTime = 0;

        function type() {
            if (appContext.getTypeSessionId() !== expectedSessionId) {
                resolve();
                return;
            }

            if (!chatState.wrappingbubble) {
                resolve();
                return;
            }

            if (wordIndex < words.length) {
                chatState.wrappingbubble._accumulatedText = (chatState.wrappingbubble._accumulatedText || "") + words[wordIndex];
                wordIndex++;

                const currentWord = words[wordIndex - 1];
                const isWhitespace = currentWord.trim() === "";
                const now = Date.now();
                const isLastWord = wordIndex === words.length;

                if (isLastWord || (now - lastRenderTime > 100)) {
                    activeMsgText.innerHTML = markdownToHTML(chatState.wrappingbubble._accumulatedText);
                    lastRenderTime = now;
                } else {
                    activeMsgText.textContent = chatState.wrappingbubble._accumulatedText;
                    activeMsgText.style.whiteSpace = 'pre-wrap';
                }

                const chatWindow = UIElements.chatWindow;
                if (chatWindow) {
                    const isNearBottom = chatWindow.scrollHeight - chatWindow.scrollTop - chatWindow.clientHeight < 150;
                    if (isNearBottom) {
                        chatWindow.scrollTop = chatWindow.scrollHeight;
                    }
                }

                const wordDelay = isWhitespace ? whitespaceDelay : typeSpeed * multiplier;
                setTimeout(type, wordDelay);
            } else {
                activeMsgText.innerHTML = markdownToHTML(chatState.wrappingbubble._accumulatedText);
                addCopyButtons(activeMsgText);
                resolve();
            }
        }
        type();
    });
}

export function playAudio(audioPath) {
    return new Promise((resolve) => {
        const src = typeof audioPath === 'string'
            ? audioPath
            : (audioPath?.data || audioPath?.audio || null);

        if (!src || typeof src !== 'string' || !src.trim()) {
            resolve();
            return;
        }

        if (chatState.currentAudio) {
            chatState.currentAudio.pause();
            chatState.currentAudio = null;
        }

        const audio = new Audio(src);
        chatState.currentAudio = audio;

        appContext.syncLive2dMouth(audio);

        const onAudioComplete = () => {
            chatState.currentAudio = null;
            resolve();
        };

        audio.onended = onAudioComplete;
        audio.onerror = onAudioComplete;

        audio.play().catch((err) => {
            console.debug("[typeAndAudio] Playback prevented or failed:", err.message);
            chatState.currentAudio = null;
            resolve();
        });
    });
}

export async function processSegment(messageList) {
    if (!messageList) {
        return;
    }
    const segments = Array.isArray(messageList) ? messageList : [messageList];
    let isFirst = true;

    for (const seg of segments) {
        if (!seg || typeof seg !== 'object') {
            continue;
        }

        const text = seg.content !== undefined ? seg.content : seg.message;
        const tone = seg.tone || 'friendly';

        appContext.triggerLive2DEmotion(tone);

        if (seg.type === 'swarm_step') {
            addChatMessage(seg);
            continue;
        }

        if (seg.type === 'tool_call' || seg.type === 'tool_result') {
            addChatMessage(seg);
            continue;
        }

        const isThought = seg.type === 'thought' || Boolean(seg.isThought) || (tone === 'thinking' && (!seg.type || seg.type === 'text'));
        if (isThought) {
            const thoughtText = typeof text === 'string' ? text.trim() : '';
            if (thoughtText && thoughtText !== '...') {
                if (!chatState.wrappingbubble) {
                    chatState.wrappingbubble = addChatMessage({
                        type: 'thought',
                        content: thoughtText,
                        tone: 'thinking',
                        meta: { sender: 'bot', ...(seg.meta || {}), isThought: true }
                    });
                } else {
                    let thoughtContainer = chatState.wrappingbubble.querySelector('.thought-container');
                    if (thoughtContainer) {
                        thoughtContainer.style.display = 'block';
                        const thoughtContent = thoughtContainer.querySelector('.thought-content');
                        if (thoughtContent) {
                            thoughtContent.innerHTML = markdownToHTML(thoughtText);
                            addCopyButtons(thoughtContent);
                        }
                    }
                    const chatBubble = chatState.wrappingbubble.querySelector('.chat-bubble');
                    if (chatBubble) {
                        chatBubble.style.display = 'block';
                    }
                }
            }
            continue;
        }

        if (text && text !== '...') {
            await typeMessage(text, isFirst);
            isFirst = false;

            try {
                const config = (typeof appContext.getConfig === 'function' ? appContext.getConfig() : null)
                    || (window.electronAPI?.getConfig ? await window.electronAPI.getConfig() : null);

                if (config?.tts?.enabled === true && window.electronAPI?.synthesizeSpeech) {
                    const response = await window.electronAPI.synthesizeSpeech({ message: text, tone });
                    const audioSource = typeof response === 'string'
                        ? response
                        : (response?.success && response?.data ? response.data : (response?.audio || null));

                    if (audioSource) {
                        await playAudio(audioSource);
                    }
                }
            } catch (e) {
                console.warn("Speech synthesis skipped or errored:", e);
            }
        }
    }

    chatState.wrappingbubble = null;
}
