// File: renderer/tabMng.js
import { UIElements } from './uiMng.js';

export function initTabs(callbacks) {
    UIElements.tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            UIElements.tabs.forEach(t => t.classList.remove('active'));
            UIElements.contents.forEach(c => c.classList.remove('active'));

            tab.classList.add('active');
            const activeTabContent = document.getElementById(tab.dataset.tab);
            activeTabContent.classList.add('active');

            if (tab.dataset.tab === 'config' && callbacks.onConfigTab) {
                callbacks.onConfigTab();
            }
        });
    });
}