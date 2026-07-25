import { chatState, setStreamingState } from './chatState.js';
import { addChatMessage, updateSwarmStreamChunk } from '../uiMng.js';
import { typeMessage, playAudio, updateTokenEstimate } from './messageRenderer/typeAndAudio.js';
import { requestStreamRender, handleStreamingChunk } from './messageRenderer/streamRenderer.js';
import { loadSessionToChat } from './messageRenderer/sessionLoader.js';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export { updateTokenEstimate, typeMessage, playAudio, requestStreamRender, handleStreamingChunk, loadSessionToChat };

export async function processSegment(segments) {
    let thoughts = "";
    let normalMessages = [];
    const expectedSessionId = window.currentTypeSessionId; 

    for (const seg of segments) {
        if (seg.isFinal) {
            setStreamingState(false);
        }
        if (seg.tone === "swarm-step") {
            updateSwarmStreamChunk(seg);
            continue;
        }
        if (seg.tone === "thinking" || seg.isThought) {
            thoughts += seg.message;
        } else {
            normalMessages.push(seg);
        }
    }

    if (chatState.wrappingbubble) {
        const textNode = chatState.wrappingbubble.querySelector('.message-text');
        const isPlaceholder = chatState.wrappingbubble.dataset?.isPlaceholder === "true";
        if (!textNode || textNode.textContent.trim() === '...' || isPlaceholder) {
            chatState.wrappingbubble.remove();
            chatState.wrappingbubble = null;
        }
    }

    let isFirstSegment = true;
    for (const seg of normalMessages) {
        const isMcp = seg.tone === "mcp-call" || seg.tone === "mcp-result" || 
                      (typeof seg.message === "string" && (seg.message.startsWith('🛠️') || seg.message.startsWith('📥')));

        if (isMcp) {
            addChatMessage('bot', seg.message, null, thoughts, null, [], seg.id, null, null, seg.agentKey ? { isSwarmInternal: true, agentKey: seg.agentKey, agentName: seg.agentName } : null);
            thoughts = ""; 
            continue;
        }

        if (!chatState.wrappingbubble) {
            let classificationClass = "";
            if (seg.message && seg.message.startsWith("[ERROR]")) classificationClass = "error";
            else if (seg.message && seg.message.startsWith("[WARNING]")) classificationClass = "warning";
            else if (seg.message && seg.message.startsWith("[INFO]")) classificationClass = "info";

            chatState.wrappingbubble = addChatMessage('bot', '', null, thoughts);
            thoughts = ""; 
            
            if (classificationClass) {
                chatState.wrappingbubble.classList.add(classificationClass);
            }

            const simulatedDelay = seg.delay !== undefined ? seg.delay : 0;
            if (simulatedDelay > 0) {
                await delay(simulatedDelay);
            }
        }

        let cleanText = seg.message || "";
        if (cleanText.startsWith("[ERROR]")) cleanText = cleanText.replace("[ERROR]", "").trim();
        else if (cleanText.startsWith("[WARNING]")) cleanText = cleanText.replace("[WARNING]", "").trim();
        else if (cleanText.startsWith("[INFO]")) cleanText = cleanText.replace("[INFO]", "").trim();

        if (seg.tone && window.triggerLive2DEmotion) {
            window.triggerLive2DEmotion(seg.tone);
        }

        await typeMessage(cleanText, isFirstSegment);
        isFirstSegment = false;

        if (window.currentTypeSessionId !== expectedSessionId) return;

        window.electronAPI.synthesizeSpeech({ ...seg, message: cleanText })
            .then(audioData => {
                if (audioData) {
                    if (chatState.currentAudio) chatState.currentAudio.pause();
                    return playAudio(audioData);
                }
            })
            .catch(error => {
                console.error("TTS Synthesis / Playback error:", error);
            });
    }

    if (chatState.wrappingbubble) {
        const timeSpan = chatState.wrappingbubble.querySelector('.time');
        if (timeSpan) timeSpan.textContent = new Date().toLocaleTimeString();
        chatState.wrappingbubble = null;
    }
    updateTokenEstimate();
}
