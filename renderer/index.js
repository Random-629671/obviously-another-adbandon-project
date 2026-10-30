import { appContext, getString } from './appContext.js';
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

    try {
        const constants = await window.electronAPI.getProjectConstants();
        appContext.setProjectConstants(constants);
    } catch (err) {
        console.debug("[index.js] Failed to fetch project constants:", err);
    }

    try {
        const { strings, lang } = await window.electronAPI.getProjectStrings();
        appContext.setProjectStrings(strings, lang);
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
                    addChatMessage('system', getString('newSessionStarted'));
                }
            }
        });
    }

    window.electronAPI.onAddChatMessage(({ sender, message }) => {
        addChatMessage(sender, message);
    });

    window.electronAPI.onSessionRenamed(({ filename, newTitle }) => {
        if (appContext.getActiveFilename() === filename) {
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