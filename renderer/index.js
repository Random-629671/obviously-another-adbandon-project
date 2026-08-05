import { initTabs, getActiveTab, loadTabTemplates } from './handlers/tabMng.js';
import { initChat, loadSessionToChat } from './handlers/chatHandler.js';
import { initHistory, openCodingSessionWorkspace } from './handlers/historyHandler.js';
import { initConfig } from './handlers/configHandler.js';
import { initRightPane } from './handlers/rightPaneHandler.js';
import { addChatMessage, refreshUIElements } from './handlers/uiMng.js';
import { initLive2D } from './handlers/live2dHandler.js';

document.addEventListener('DOMContentLoaded', async () => {
    window.addEventListener('dragover', (e) => e.preventDefault(), false);
    window.addEventListener('drop', (e) => e.preventDefault(), false);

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

    await loadTabTemplates();
    refreshUIElements();

    initTabs({
        onChatTab: () => {
            initHistory('chat');
        },
        onCodingTab: () => {
            initHistory('coding');
        },
        onConfigTab: () => {
            initConfig();
        }
    });
    
    await initChat();
    initHistory('chat');
    initRightPane();
    initLive2D();

    const newChatButton = document.getElementById('new-chat-button');
    if (newChatButton) {
        newChatButton.addEventListener('click', async () => {
            const currentTab = getActiveTab();
            if (currentTab === 'coding') {
                const res = await window.electronAPI.createCodingSession({ title: "New Coding Session" });
                if (res && res.success) {
                    await initHistory('coding');
                    openCodingSessionWorkspace(res.filename);
                }
            } else {
                const res = await window.electronAPI.newChatSession();
                if (res && res.success) {
                    await initHistory('chat');

                    const chatWindow = document.querySelector('.chat-window');
                    if (chatWindow) chatWindow.innerHTML = '';
                    document.getElementById('token-count').textContent = '0 tokens';

                    loadSessionToChat(res.filename);
                    addChatMessage('system', window.getString('newSessionStarted'));
                }
            }
        });
    }

    const newCodingSessionBtn = document.getElementById('new-coding-session-btn');
    if (newCodingSessionBtn) {
        newCodingSessionBtn.addEventListener('click', async () => {
            const res = await window.electronAPI.createCodingSession({ title: "New Coding Session" });
            if (res && res.success) {
                await initHistory('coding');
                openCodingSessionWorkspace(res.filename);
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
