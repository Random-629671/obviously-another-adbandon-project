import { appContext, getString } from '../../../appContext.js';
import { UIElements, addChatMessage, addDateSeparator } from '../../uiMng.js';
import { updateTokenEstimate } from './typeAndAudio.js';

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
    if (targetChatWindow) targetChatWindow.innerHTML = '';
    
    if (!sessionData || !sessionData.turns) {
        appContext.setActiveSessionTurnsCount(0);
        addChatMessage('system', getString('emptySession'));
        return;
    }

    appContext.setActiveSessionTurnsCount(sessionData.turns.length);

    let displayName = sessionData.title || "New Conversation";
    const activeChatTitle = document.getElementById('active-chat-title');
    if (activeChatTitle) activeChatTitle.textContent = displayName;

    const codingActiveTitle = document.getElementById('coding-active-title');
    if (codingActiveTitle) codingActiveTitle.textContent = displayName;

    document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
    const matchingItem = document.querySelector(`.sidebar-history-item[data-filename="${filename}"]`);
    if (matchingItem) matchingItem.classList.add('active');

    let thoughtsBuffer = "";
    let lastDateStr = "";

    sessionData.turns.forEach((turn, index) => {
        let textToDisplay = turn.text || "";
        const turnDate = new Date(turn.createTime).toLocaleDateString();
        if (turnDate !== lastDateStr) {
            if (index > 0) addDateSeparator(turnDate);
            lastDateStr = turnDate;
        }

        if (!turn.isThought && typeof textToDisplay === 'string' && textToDisplay.includes('<think>')) {
            const thinkRegex = /<think>([\s\S]*?)<\/think>/gi;
            textToDisplay = textToDisplay.replace(thinkRegex, (match, p1) => {
                thoughtsBuffer += p1.trim() + "\n";
                return "";
            }).trim();
        }

        if (turn.isThought) {
            thoughtsBuffer += (turn.text || "") + "\n";
            return;
        }

        const sender = (turn.role === 'model' || turn.role === 'system') ? 'bot' : 'user';
        const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        const turnCallId = turn.toolResult?.id || turn.toolCalls?.[0]?.id || null;

        const isToolTurn = !!(turn.toolResult || (turn.toolCalls && turn.toolCalls.length > 0));

        const hasErrorText = !isToolTurn && typeof textToDisplay === 'string' && (
            textToDisplay.startsWith('[ERROR]') ||
            textToDisplay.startsWith('[Swarm Error]') ||
            textToDisplay.startsWith('[Agent Error]') ||
            textToDisplay.startsWith('⚠️ **[Agent Error]**') ||
            textToDisplay.startsWith('⚠️ **[Swarm Error]**')
        );

        const isError = !isToolTurn && !!(turn.isError || turn.metadata?.isError || hasErrorText);

        const turnMetadata = turn.metadata 
            ? { ...turn.metadata, isError } 
            : (isError ? { isError: true } : null);

        addChatMessage(
            sender, 
            textToDisplay, 
            turn.createTime, 
            thoughtsBuffer.trim(), 
            index, 
            turnAttachments,
            turnCallId, 
            turn.toolCalls,
            turn.toolResult,
            turnMetadata
        );
        thoughtsBuffer = "";
    });

    if (targetChatWindow) targetChatWindow.scrollTop = targetChatWindow.scrollHeight;
    updateTokenEstimate();
    
    if (!isCodingMode && !sessionData.isCodingSession) {
        const chatTabButton = document.querySelector('[data-tab="chat"]');
        if (chatTabButton && !chatTabButton.classList.contains('active')) {
            chatTabButton.click();
        }
    }
}