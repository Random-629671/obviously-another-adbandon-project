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
        if (seg.type === "swarm_step") {
            updateSwarmStreamChunk(seg);
            continue;
        }
        if (seg.type === "thought") {
            thoughts += seg.content;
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
        const isMcp = seg.type === "tool_call" || seg.type === "tool_result";

        if (isMcp) {
            addChatMessage('bot', seg, null, thoughts);
            thoughts = ""; 
            continue;
        }

        if (!chatState.wrappingbubble) {
            chatState.wrappingbubble = addChatMessage('bot', { type: seg.type, content: "" }, null, thoughts);
            thoughts = ""; 
            
            const simulatedDelay = seg.delay !== undefined ? seg.delay : 0;
            if (simulatedDelay > 0) {
                await delay(simulatedDelay);
            }
        }

        let cleanText = seg.content || "";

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