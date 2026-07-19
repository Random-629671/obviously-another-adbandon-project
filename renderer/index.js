import { initTabs } from './tabMng.js';
import { initChat, loadSessionToChat } from './chatHandler.js';
import { initHistory } from './historyHandler.js';
import { initConfig } from './configHandler.js';
import { initRightPane } from './rightPaneHandler.js';
import { addChatMessage } from './uiMng.js';
import { initLive2D } from './live2dHandler.js';

document.addEventListener('DOMContentLoaded', async () => {
    window.addEventListener('dragover', (e) => e.preventDefault(), false);
    window.addEventListener('drop', (e) => e.preventDefault(), false);

    // Định nghĩa hàm dịch dự phòng ban đầu để ngăn chặn lỗi runtime Type Error
    window.getString = (key) => key;

    try {
        window.projectConstants = await window.electronAPI.getProjectConstants();
        if (!window.projectConstants) {
            console.debug("[index.js] Loaded projectConstants is empty.");
        }
    } catch (err) {
        console.debug("[index.js] Failed to fetch project constants:", err);
    }

    try {
        const { strings, lang } = await window.electronAPI.getProjectStrings();
        if (strings) {
            window.projectStrings = strings[lang] || strings['en'];
            window.currentLang = lang;
            window.getString = (key, ...args) => {
                if (!window.projectStrings) {
                    console.debug(`[index.js] Project strings not loaded, cannot get key: ${key}`);
                    return key;
                }
                let val = window.projectStrings[key] || key;
                if (args.length > 0) {
                    for (let i = 0; i < args.length; i++) {
                        val = val.replace(new RegExp(`\\{${i}\\}`, 'g'), args[i]);
                    }
                }
                return val;
            };
        }
    } catch (err) {
        console.debug("[index.js] Failed to fetch project strings, falling back to identity function:", err);
    }

    initTabs({
        onConfigTab: () => initConfig()
    });
    
    initChat();
    initHistory();
    initRightPane();
    initLive2D();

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
                addChatMessage('system', window.getString('new_session_started'));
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
