import { initTabs } from './tabMng.js';
import { initChat, loadSessionToChat } from './chatHandler.js';
import { initHistory } from './historyHandler.js';
import { initConfig } from './configHandler.js';
import { initRightPane } from './rightPaneHandler.js';
import { addChatMessage } from './uiMng.js';

document.addEventListener('DOMContentLoaded', () => {
    // KHÓA TOÀN CỤC CHỐNG RƠI FILE LÀM TRÌNH DUYỆT TỰ ĐỘNG CHUYỂN TRANG
    window.addEventListener('dragover', (e) => e.preventDefault(), false);
    window.addEventListener('drop', (e) => e.preventDefault(), false);

    initTabs({
        onConfigTab: () => initConfig()
    });
    
    initChat();
    initHistory();
    initRightPane();

    const newChatButton = document.getElementById('new-chat-button');
    if (newChatButton) {
        newChatButton.addEventListener('click', async () => {
            const res = await window.electronAPI.newChatSession();
            if (res && res.success) {
                await initHistory();

                const chatWindow = document.querySelector('.chat-window');
                if (chatWindow) chatWindow.innerHTML = '';
                document.getElementById('token-count').textContent = '0 tokens';

                loadSessionToChat(res.filename);
                addChatMessage('system', 'Started a new conversation. Ask me anything!');
            }
        });
    }

    window.electronAPI.onAddChatMessage(({ sender, message }) => {
        addChatMessage(sender, message);
    });

    window.electronAPI.onSessionRenamed(({ filename, newTitle }) => {
        if (window.currentActiveFilename === filename) {
            const headerTitle = document.getElementById('active-chat-title');
            if (headerTitle) {
                headerTitle.textContent = newTitle;
            }
        }
        
        const sidebarItem = document.querySelector(`.sidebar-history-item[data-filename="${filename}"] .sidebar-history-title`);
        if (sidebarItem) {
            sidebarItem.textContent = newTitle;
        }
    });
});