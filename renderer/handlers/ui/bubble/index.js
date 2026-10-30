import { UIElements } from '../domHelpers.js';
import { createSwarmBox } from '../swarmBoxRenderer.js';
import { normalizePayload } from './payloadNormalizer.js';
import { resolveTurnIndex } from './turnIndex.js';
import { renderToolResultBubble } from './toolResultBubble.js';
import { renderToolCallBubble } from './toolCallBubble.js';
import { renderTextBubble } from './textBubble.js';

export function addChatMessage(sender, message, timestamp, thoughts = "", index = null, attachments = [], callId = null, toolCalls = null, toolResult = null, metadata = null) {
    const payload = normalizePayload(sender, message, timestamp, thoughts, index, attachments, callId, toolCalls, toolResult, metadata);
    const targetChatContainer = UIElements.chatWindow || document.querySelector('.chat-window');

    if (payload.type === "swarm_step") {
        const agentName = payload.meta.agentName || "Agent";
        const agentKey = payload.meta.agentKey || `history_${index}_${agentName}`;

        let textToDisplay = payload.content || "";
        let agentThoughts = payload.meta.thoughts || thoughts || "";
        if (!agentThoughts && typeof textToDisplay === 'string' && textToDisplay.includes('<think>')) {
            const thinkRegex = /<think>([\s\S]*?)<\/think>/gi;
            textToDisplay = textToDisplay.replace(thinkRegex, (match, p1) => {
                agentThoughts += p1.trim() + "\n";
                return "";
            }).trim();
        }

        if (textToDisplay || agentThoughts) {
            createSwarmBox(agentName, agentKey, 'completed', textToDisplay, agentThoughts, index, timestamp);
        }
        return null;
    }

    const targetAgentKey = payload.meta.agentKey;
    let targetSwarmContainer = null;

    if (targetAgentKey && targetChatContainer) {
        let existingSwarm = targetChatContainer.querySelector(`.swarm-container[data-agent-key="${targetAgentKey}"] .swarm-body`);
        if (!existingSwarm) {
            const newSwarm = createSwarmBox(payload.meta.agentName || "Swarm Agent", targetAgentKey, 'completed');
            existingSwarm = newSwarm.bodyEl;
        }
        targetSwarmContainer = existingSwarm;
    }

    const turnIndex = resolveTurnIndex(index, sender, targetChatContainer);

    switch (payload.type) {
        case "tool_result":
            return renderToolResultBubble({
                payload,
                sender,
                turnIndex,
                timestamp,
                targetChatContainer,
                targetSwarmContainer
            });

        case "tool_call":
            return renderToolCallBubble({
                payload,
                sender,
                turnIndex,
                timestamp,
                targetChatContainer,
                targetSwarmContainer
            });

        default:
            return renderTextBubble({
                payload,
                sender,
                turnIndex,
                timestamp,
                thoughts,
                attachments,
                targetChatContainer
            });
    }
}