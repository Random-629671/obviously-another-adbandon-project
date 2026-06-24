// File: renderer/index.js
import { initTabs } from './tabMng.js';
import { initChat } from './chatHandler.js';
import { initHistory } from './historyHandler.js';
import { initConfig } from './configHandler.js';
import { initRightPane } from './rightPaneHandler.js';
import { addChatMessage } from './uiMng.js';

document.addEventListener('DOMContentLoaded', () => {
    // 1. Khởi động Tabs
    initTabs({
        onConfigTab: () => initConfig()
    });
    
    // 2. Khởi động các Module chức năng
    initChat();
    initHistory();
    initRightPane();

    // 3. Xử lý nút New Chat ở Sidebar phía trái
    const newChatButton = document.getElementById('new-chat-button');
    if (newChatButton) {
        newChatButton.addEventListener('click', async () => {
            // Gọi IPC khởi tạo xoá session cũ ở BE
            await window.electronAPI.newChatSession();
            
            // Xoá màn hình chat hiện tại
            const chatWindow = document.querySelector('.chat-window');
            if (chatWindow) chatWindow.innerHTML = '';

            // Bỏ active tất cả các session bên thanh Sidebar
            document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));

            addChatMessage('system', 'Started a new conversation. Ask me anything!');
        });
    }

    // Nhận sự kiện từ tiến trình chính Electron
    window.electronAPI.onAddChatMessage(({ sender, message }) => {
        addChatMessage(sender, message);
    });
});