import { UIElements } from '../domHelpers.js';
import { createSwarmBox } from '../swarmBoxRenderer.js';
import { normalizePayload } from './payloadNormalizer.js';
import { resolveTurnIndex } from './turnIndex.js';
import { renderToolResultBubble } from './toolResultBubble.js';
import { renderToolCallBubble } from './toolCallBubble.js';
import { renderTextBubble } from './textBubble.js';
import { getString } from '../../../appContext.js';

/**
 * Kết xuất bong bóng suy nghĩ (Thought Bubble) độc lập, có thể đóng/mở trực quan.
 * @param {Record<string, any>} options
 * @returns {HTMLElement|null}
 */
export function createThoughtBubble(options) {
    const {
        payload = {},
        sender = 'bot',
        turnIndex,
        timestamp,
        thoughts = '',
        targetChatContainer,
        targetSwarmContainer
    } = options || {};

    const resolvedChatContainer = targetSwarmContainer || targetChatContainer || UIElements.chatWindow || document.querySelector('.chat-window');
    const resolvedTurnIndex = resolveTurnIndex(turnIndex, sender, resolvedChatContainer);
    const thoughtText = thoughts || payload?.content || payload?.meta?.thoughts || '';

    const bubbleEl = renderTextBubble({
        payload: {
            ...payload,
            type: 'thought',
            content: thoughtText
        },
        sender,
        turnIndex: resolvedTurnIndex,
        timestamp,
        thoughts: thoughtText,
        attachments: [],
        targetChatContainer: resolvedChatContainer
    });

    if (bubbleEl) {
        bubbleEl._accumulatedThoughts = thoughtText;
        const thoughtContainer = bubbleEl.querySelector('.thought-container');
        if (thoughtContainer) {
            thoughtContainer.style.display = 'block';
            const headerEl = thoughtContainer.querySelector('.thought-header');
            if (headerEl && !headerEl.textContent?.trim()) {
                headerEl.textContent = (typeof getString === 'function' ? getString('thinkingProcess') : '') || '🧠 TIẾN TRÌNH SUY NGHĨ';
            }
            const thoughtContent = thoughtContainer.querySelector('.thought-content');
            if (thoughtContent && !thoughtContent.textContent?.trim() && thoughtText) {
                thoughtContent.textContent = thoughtText;
            }
        }
        const msgText = bubbleEl.querySelector('.message-text');
        if (msgText) {
            msgText.style.display = 'none';
        }
        const chatBubble = bubbleEl.querySelector('.chat-bubble');
        if (chatBubble) {
            chatBubble.style.display = 'block';
        }
    }

    return bubbleEl;
}

/**
 * Kết xuất bong bóng cảnh báo lỗi (Error Bubble) riêng biệt với khung viền màu đỏ.
 * @param {Record<string, any>} options
 * @returns {HTMLElement|null}
 */
export function renderErrorBubble(options) {
    const {
        payload = {},
        sender = 'bot',
        turnIndex,
        timestamp,
        targetChatContainer,
        targetSwarmContainer
    } = options || {};

    const resolvedChatContainer = targetSwarmContainer || targetChatContainer || UIElements.chatWindow || document.querySelector('.chat-window');
    const resolvedTurnIndex = resolveTurnIndex(turnIndex, sender, resolvedChatContainer);
    const errorContent = payload?.content || payload?.message || 'Unknown error occurred.';

    const errorPayload = {
        ...payload,
        type: 'error',
        content: errorContent,
        tone: 'serious',
        meta: {
            ...(payload?.meta || {}),
            isError: true,
            sender
        }
    };

    const bubbleEl = renderTextBubble({
        payload: errorPayload,
        sender,
        turnIndex: resolvedTurnIndex,
        timestamp,
        thoughts: '',
        attachments: [],
        targetChatContainer: resolvedChatContainer
    });

    if (bubbleEl) {
        bubbleEl.classList.add('error');
        const chatBubble = bubbleEl.querySelector('.chat-bubble');
        if (chatBubble) {
            chatBubble.classList.add('error');
            chatBubble.style.display = 'block';
        }
        const msgText = bubbleEl.querySelector('.message-text');
        if (msgText) {
            msgText.style.display = 'block';
        }
    }

    return bubbleEl;
}

/**
 * Điểm vào điều phối tạo bong bóng chat trên giao diện theo Envelope Pattern.
 * @param {any} envelope
 * @param  {...any} legacyArgs
 * @returns {HTMLElement|null}
 */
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
        case "thought":
            return createThoughtBubble({
                payload,
                sender,
                turnIndex,
                timestamp,
                thoughts: payload.content || thoughts,
                targetChatContainer,
                targetSwarmContainer
            });

        case "error":
            return renderErrorBubble({
                payload,
                sender,
                turnIndex,
                timestamp,
                targetChatContainer,
                targetSwarmContainer
            });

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
            if (payload.isThought || payload.meta?.isThought || payload.tone === 'thinking') {
                return createThoughtBubble({
                    payload,
                    sender,
                    turnIndex,
                    timestamp,
                    thoughts: payload.content || thoughts,
                    targetChatContainer,
                    targetSwarmContainer
                });
            }
            if (payload.meta?.isError) {
                return renderErrorBubble({
                    payload,
                    sender,
                    turnIndex,
                    timestamp,
                    targetChatContainer,
                    targetSwarmContainer
                });
            }
            return renderTextBubble({
                payload,
                sender,
                turnIndex,
                timestamp,
                thoughts,
                attachments,
                targetChatContainer: targetSwarmContainer || targetChatContainer
            });
    }
}
