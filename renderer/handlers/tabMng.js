import { UIElements } from './uiMng.js';

let activeTabName = 'chat';

export function getActiveTab() {
    return activeTabName;
}

export function initTabs(callbacks = {}) {
    const tabButtons = document.querySelectorAll('.tab-button');
    const tabContents = document.querySelectorAll('.tab-content');

    tabButtons.forEach(tab => {
        tab.addEventListener('click', () => {
            tabButtons.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            tab.classList.add('active');
            const targetTabId = tab.dataset.tab;
            activeTabName = targetTabId;

            const activeTabContent = document.getElementById(targetTabId);
            if (activeTabContent) {
                activeTabContent.classList.add('active');
            }

            if (targetTabId === 'chat' && callbacks.onChatTab) {
                callbacks.onChatTab();
            } else if (targetTabId === 'coding' && callbacks.onCodingTab) {
                callbacks.onCodingTab();
            } else if (targetTabId === 'config' && callbacks.onConfigTab) {
                callbacks.onConfigTab();
            }
        });
    });
}
