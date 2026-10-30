import { UIElements } from './uiMng.js';
import { initHistory } from './historyHandler.js';
import { loadSessionToChat } from './chat/messageRenderer.js';
import { openCodingSessionWorkspace } from './history/codingWorkspace.js';
import { appContext } from '../appContext.js';

let activeTabName = 'chat';
let isTemplatesLoaded = false;

export function getActiveTab() {
    return activeTabName;
}

export async function loadTabTemplates() {
    if (isTemplatesLoaded) return;
    try {
        const chatHtml = await fetch('tabs/chat.html').then(r => r.text());
        document.getElementById('chat').innerHTML = chatHtml;

        const codingHtml = await fetch('tabs/coding.html').then(r => r.text());
        document.getElementById('coding').innerHTML = codingHtml;

        const configHtml = await fetch('tabs/config.html').then(r => r.text());
        document.getElementById('config').innerHTML = configHtml;
        
        isTemplatesLoaded = true;
    } catch (err) {
        console.error("Failed to load fragment tab templates:", err);
    }
}

export function initTabs(callbacks = {}) {
    const tabButtons = document.querySelectorAll('.tab-button');
    const tabContents = document.querySelectorAll('.tab-content');
    const rightPane = document.querySelector('.right-pane');

    tabButtons.forEach(tab => {
        tab.addEventListener('click', async () => {
            tabButtons.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            tab.classList.add('active');
            const targetTabId = tab.dataset.tab;
            activeTabName = targetTabId;

            const activeTabContent = document.getElementById(targetTabId);
            if (activeTabContent) {
                activeTabContent.classList.add('active');
            }

            if (rightPane) {
                if (targetTabId === 'config') {
                    rightPane.style.display = 'none';
                } else {
                    rightPane.style.display = 'flex';
                }
            }

            if (targetTabId === 'chat') {
                try {
                    const cfg = await window.electronAPI.getConfigFile('config.json');
                    if (cfg && cfg.coding_mode_active) {
                        cfg.coding_mode_active = false;
                        await window.electronAPI.saveConfigFile({ filename: 'config.json', data: cfg });
                    }
                } catch (e) {
                    console.error("Failed to deactivate coding mode on tab switch:", e);
                }

                const chatWin = document.querySelector('#chat .chat-window');
                if (chatWin) UIElements.chatWindow = chatWin;
                await initHistory('chat');

                const indexData = await window.electronAPI.getHistoryIndex();
                const codingFilesSet = new Set([
                    ...(indexData.codingRoot || []),
                    ...Object.values(indexData.codingFolders || {}).flat(),
                    ...Object.keys(indexData.codingMetadata || {})
                ]);

                const lastNormal = appContext.getLastNormalFilename();
                const normalFiles = (indexData.root || []).filter(f => !codingFilesSet.has(f));

                if (lastNormal && !codingFilesSet.has(lastNormal)) {
                    await loadSessionToChat(lastNormal, false);
                } else if (normalFiles.length > 0) {
                    await loadSessionToChat(normalFiles[0], false);
                } else {
                    const folderFiles = Object.values(indexData.folders || {}).flat().filter(f => !codingFilesSet.has(f));
                    if (folderFiles.length > 0) {
                        await loadSessionToChat(folderFiles[0], false);
                    } else {
                        const { switchToNewChatScreen } = await import('./chat/chatState.js');
                        switchToNewChatScreen();
                    }
                }

                if (callbacks.onChatTab) callbacks.onChatTab();

            } else if (targetTabId === 'coding') {
                const codingWin = document.getElementById('coding-chat-window');
                if (codingWin) UIElements.chatWindow = codingWin;
                await initHistory('coding');

                const indexData = await window.electronAPI.getHistoryIndex();
                const lastCoding = appContext.getLastCodingFilename();
                const allCodingFiles = [
                    ...(indexData.codingRoot || []),
                    ...Object.values(indexData.codingFolders || {}).flat()
                ];

                if (lastCoding && allCodingFiles.includes(lastCoding)) {
                    await openCodingSessionWorkspace(lastCoding, initHistory);
                }

                if (callbacks.onCodingTab) callbacks.onCodingTab();

            } else if (targetTabId === 'config') {
                if (callbacks.onConfigTab) callbacks.onConfigTab();
            }
        });
    });
}