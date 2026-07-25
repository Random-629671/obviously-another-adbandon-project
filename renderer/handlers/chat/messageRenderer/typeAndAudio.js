import { chatState } from '../chatState.js';
import { UIElements, markdownToHTML, addCopyButtons } from '../../uiMng.js';

export async function updateTokenEstimate() {
    const tokens = await window.electronAPI.getActiveSessionTokenCount();
    const tokenCounter = document.getElementById('token-count');
    if (tokenCounter) tokenCounter.textContent = `${tokens} tokens`;
}

export function typeMessage(text, isFirstSegment) {
    const expectedSessionId = window.currentTypeSessionId; 
    const typeSpeed = window.projectConstants.typing.speed;
    const whitespaceDelay = window.projectConstants.typing.whitespaceDelay;
    const multiplier = window.projectConstants.typing.speedMultiplier;

    return new Promise(resolve => {
        const activeMsgText = chatState.wrappingbubble?.querySelector('.message-text');
        if (!activeMsgText) {
            resolve();
            return;
        }
        
        if (isFirstSegment) {
            chatState.wrappingbubble._accumulatedText = "";
            const thoughtContainer = chatState.wrappingbubble.querySelector('.thought-container');
            if (thoughtContainer && !thoughtContainer.classList.contains('collapsed')) {
                thoughtContainer.classList.add('collapsed');
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughtContent.textContent);
                    addCopyButtons(thoughtContent);
                }
            }
        }

        const words = text.split(/(\s+)/);
        let wordIndex = 0;
        let lastRenderTime = 0;

        function type() {
            if (window.currentTypeSessionId !== expectedSessionId) {
                resolve();
                return;
            }

            if (wordIndex < words.length) {
                chatState.wrappingbubble._accumulatedText += words[wordIndex];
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
        if (!audioPath) { resolve(); return; }
        if (chatState.currentAudio) { chatState.currentAudio.pause(); chatState.currentAudio = null; }

        const audio = new Audio(audioPath);
        chatState.currentAudio = audio;

        if (window.live2dMouthSync) {
            window.live2dMouthSync(audio);
        }

        audio.onended = () => { chatState.currentAudio = null; resolve(); };
        audio.onerror = () => resolve();
        audio.play().catch(() => resolve());
    });
}
