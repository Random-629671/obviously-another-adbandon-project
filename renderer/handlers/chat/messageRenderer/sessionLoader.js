import { UIElements, addChatMessage, addDateSeparator } from '../../uiMng.js';
import { updateTokenEstimate } from './typeAndAudio.js';

export async function loadSessionToChat(filename) {
    window.currentActiveFilename = filename;
    UIElements.chatWindow.innerHTML = `<div style="text-align: center; margin: 20px; color: #b9bbbe;">${window.getString('loadingSession')}</div>`;
    const sessionData = await window.electronAPI.loadHistorySession(filename);
    UIElements.chatWindow.innerHTML = '';
    
    if (!sessionData || !sessionData.turns) {
        addChatMessage('system', window.getString('emptySession'));
        return;
    }

    let displayName = sessionData.title || "New Conversation";
    document.getElementById('active-chat-title').textContent = displayName;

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
        
        addChatMessage(
            sender, 
            textToDisplay, 
            turn.createTime, 
            thoughtsBuffer.trim(), 
            index, 
            turnAttachments,
            null, 
            turn.toolCalls,
            turn.toolResult,
            turn.metadata
        );
        thoughtsBuffer = "";
    });

    UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
    updateTokenEstimate();
    
    const chatTabButton = document.querySelector('[data-tab="chat"]');
    if (chatTabButton) chatTabButton.click();
}
