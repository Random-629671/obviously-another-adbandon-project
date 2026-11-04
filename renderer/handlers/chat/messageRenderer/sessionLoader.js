// @ts-check
import { appContext, getString } from '../../../appContext.js';
import { UIElements, addChatMessage, addDateSeparator } from '../../uiMng.js';
import { updateTokenEstimate } from './typeAndAudio.js';

/**
 * Tải phiên trò chuyện vào giao diện người dùng.
 * Tuân thủ DoD Phase 3.5: Cấm dò lỗi bằng tiền tố chuỗi, dùng cờ boolean isError và mảng attachments chuẩn hóa.
 * 
 * @param {string} filename
 * @param {boolean} [isCodingMode=false]
 * @returns {Promise<void>}
 */
export async function loadSessionToChat(filename, isCodingMode = false) {
    appContext.setActiveFilename(filename);
    if (isCodingMode) {
        appContext.setLastCodingFilename(filename);
    } else {
        appContext.setLastNormalFilename(filename);
    }
    
    const targetChatWindow = isCodingMode 
        ? document.getElementById('coding-chat-window') 
        : (document.getElementById('chat-window') || document.querySelector('#chat .chat-window') || UIElements.chatWindow);

    if (targetChatWindow) {
        UIElements.chatWindow = targetChatWindow;
        targetChatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${getString('loadingSession')}</div>`;
    }

    const sessionData = await window.electronAPI.loadHistorySession(filename);
    if (targetChatWindow) {
        targetChatWindow.innerHTML = '';
    }
    
    if (!sessionData || !sessionData.turns) {
        appContext.setActiveSessionTurnsCount(0);
        addChatMessage({
            id: `empty_${Date.now()}`,
            type: 'status',
            content: getString('emptySession'),
            tone: 'neutral',
            meta: { sender: 'system' }
        });
        return;
    }

    appContext.setActiveSessionTurnsCount(sessionData.turns.length);

    const displayName = sessionData.title || "New Conversation";
    const activeChatTitle = document.getElementById('active-chat-title');
    if (activeChatTitle) {
        activeChatTitle.textContent = displayName;
    }

    const codingActiveTitle = document.getElementById('coding-active-title');
    if (codingActiveTitle) {
        codingActiveTitle.textContent = displayName;
    }

    document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
    const matchingItem = document.querySelector(`.sidebar-history-item[data-filename="${filename}"]`);
    if (matchingItem) {
        matchingItem.classList.add('active');
    }

    let thoughtsBuffer = "";
    let lastDateStr = "";

    sessionData.turns.forEach((turn, index) => {
        const turnDate = new Date(turn.createTime).toLocaleDateString();
        if (turnDate !== lastDateStr) {
            if (index > 0) {
                addDateSeparator(turnDate);
            }
            lastDateStr = turnDate;
        }

        if (turn.isThought) {
            thoughtsBuffer += (turn.text || "") + "\n";
            return;
        }

        const sender = (turn.role === 'model' || turn.role === 'system') ? 'bot' : 'user';
        const turnAttachments = Array.isArray(turn.attachments) ? turn.attachments : [];
        const callId = turn.toolResult?.id || turn.toolCalls?.[0]?.id || null;
        const toolName = turn.toolResult?.name || turn.toolCalls?.[0]?.name || '';
        const args = turn.toolCalls?.[0]?.args || null;

        const isExplicitError = Boolean(turn.isError === true || turn.metadata?.isError === true || turn.metadata?.type === 'error');

        /** @type {import('../../../../utils/core/contracts/contractTypes.js').EnvelopeType} */
        let type = 'text';
        if (isExplicitError) {
            type = 'error';
        } else if (Array.isArray(turn.toolCalls) && turn.toolCalls.length > 0) {
            type = 'tool_call';
        } else if (turn.toolResult) {
            type = 'tool_result';
        } else if (turn.metadata?.isSwarmInternal) {
            type = 'swarm_step';
        }

        /** @type {import('../../../../utils/core/contracts/contractTypes.js').ChatEnvelope} */
        const envelope = {
            id: `turn_${index}_${turn.id || Date.now()}`,
            type,
            content: turn.text || "",
            tone: isExplicitError ? 'serious' : 'neutral',
            meta: {
                sender,
                turnIndex: index,
                timestamp: turn.createTime || Date.now(),
                thoughts: thoughtsBuffer.trim(),
                attachments: turnAttachments,
                callId,
                toolName,
                args,
                toolCalls: turn.toolCalls || null,
                toolResult: turn.toolResult || null,
                agentKey: turn.metadata?.agentKey || null,
                agentName: turn.metadata?.agentName || null,
                isStepDone: Boolean(turn.metadata?.isStepDone),
                isError: isExplicitError,
                ...(turn.metadata || {})
            }
        };

        addChatMessage(envelope);
        thoughtsBuffer = "";
    });

    if (targetChatWindow) {
        targetChatWindow.scrollTop = targetChatWindow.scrollHeight;
    }
    updateTokenEstimate();
    
    if (!isCodingMode && !sessionData.isCodingSession) {
        const chatTabButton = /** @type {HTMLElement|null} */ (document.querySelector('[data-tab="chat"]'));
        if (chatTabButton && !chatTabButton.classList.contains('active')) {
            chatTabButton.click();
        }
    }
}