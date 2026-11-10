import { UIElements } from '../domHelpers.js';
import { createSwarmBox } from '../swarmBoxRenderer.js';
import { normalizePayload } from './payloadNormalizer.js';
import { resolveTurnIndex } from './turnIndex.js';
import { renderToolResultBubble } from './toolResultBubble.js';
import { renderToolCallBubble } from './toolCallBubble.js';
import { renderTextBubble } from './textBubble.js';

export function addChatMessage(envelope, ...legacyArgs) {
    const payload = normalizePayload(envelope, ...legacyArgs);
    const targetChatContainer = UIElements.chatWindow || document.querySelector('.chat-window');

    const sender = payload.meta.sender || 'bot';
    const index = payload.meta.turnIndex;
    const timestamp = payload.meta.timestamp;
    const thoughts = payload.meta.thoughts || '';
    const attachments = payload.meta.attachments || [];

    if (payload.type === "swarm_step") {
        const agentName = payload.meta.agentName || "Agent";
        const agentKey = payload.meta.agentKey || `history_${index}_${agentName}`;
        const textToDisplay = payload.content || "";
        const agentThoughts = payload.meta.thoughts || thoughts || "";
        const isStepDone = Boolean(payload.meta.isStepDone || payload.meta.status === 'completed' || payload.meta.isDone);
        const isCancelled = Boolean(payload.meta.isCancelled || payload.meta.status === 'cancelled');

        const swarmStatus = isCancelled ? 'cancelled' : 'completed';

        if (isStepDone || isCancelled || textToDisplay || agentThoughts) {
            createSwarmBox(agentName, agentKey, swarmStatus, textToDisplay, agentThoughts, index, timestamp);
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