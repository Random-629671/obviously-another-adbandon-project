import { UIElements } from './uiMng.js';

let activeTabName = 'chat';
let isTemplatesLoaded = false;

export function getActiveTab() {
    return activeTabName;
}

// Hàm tải động các tệp HTML tab an toàn khi khởi tạo ứng dụng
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

            // Tự động kiểm soát việc đóng/mở panel tham số mô hình (right-pane)
            if (rightPane) {
                if (targetTabId === 'config') {
                    rightPane.style.display = 'none';
                } else {
                    rightPane.style.display = 'flex';
                }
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