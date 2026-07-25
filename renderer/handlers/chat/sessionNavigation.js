import { chatState } from './chatState.js';
import { initHistory } from '../historyHandler.js';
import { loadSessionToChat } from './messageRenderer.js';

export function setupChatActions() {
    window.chatActions = {
        rerun: async (index) => {
            const filename = window.currentActiveFilename;
            if (!filename) return;

            const sessionData = await window.electronAPI.loadHistorySession(filename);
            if (!sessionData || !sessionData.turns) return;

            const targetTurn = sessionData.turns[index];
            if (!targetTurn) return;

            let modelTurnIndex = index;
            if (targetTurn.role === 'user') {
                modelTurnIndex = index + 1;
            }

            const messages = document.querySelectorAll('.message[data-index]');
            messages.forEach(msg => {
                const idx = parseInt(msg.dataset.index, 10);
                if (idx >= modelTurnIndex) msg.remove();
            });

            chatState.wrappingbubble = null;
            chatState.streamingBubble = null;

            await window.electronAPI.rerunTurn({ filename, index });
            loadSessionToChat(filename);
        },
        delete: async (index) => {
            const filename = window.currentActiveFilename;
            if (!filename) return;
            if (confirm(window.getString('confirmDeleteTurn'))) {
                const res = await window.electronAPI.deleteTurn({ filename, index });
                if (res.success) {
                    loadSessionToChat(filename);
                }
            }
        },
        branch: async (index) => {
            const filename = window.currentActiveFilename;
            if (!filename) return;
            const res = await window.electronAPI.branchSession({ filename, index });
            if (res.success) {
                await initHistory();
                loadSessionToChat(res.filename);
            }
        }
    };
}