import { loadSessionToChat } from './chatHandler.js';

export async function initHistory() {
    const sidebarHistoryList = document.getElementById('sidebar-history-list');
    if (!sidebarHistoryList) return;

    sidebarHistoryList.innerHTML = '<div style="text-align: center; margin: 10px; color: #b9bbbe; font-size: 12px;">Loading past chats...</div>';
    const sessions = await window.electronAPI.getHistorySessions();

    if (!sessions || sessions.length === 0) {
        sidebarHistoryList.innerHTML = '<div style="text-align: center; margin: 10px; color: #b9bbbe; font-size: 12px;">No past conversations.</div>';
        return;
    }

    sidebarHistoryList.innerHTML = '';

    // Sắp xếp các phiên chat (mới nhất lên trên cùng đầu danh sách)
    sessions.reverse().forEach(sessionFile => {
        const item = document.createElement('div');
        item.className = 'sidebar-history-item';
        
        // Chuẩn hóa giao diện hiển thị tên Session
        let displayName = sessionFile.replace('.json', '');
        const match = displayName.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})_(.+)$/);
        if (match) {
            const [_, date, hr, min, sec, id] = match;
            displayName = `${date} ${hr}:${min}:${sec} (${id.substring(0, 6)})`;
        } else {
            displayName = displayName.replace('history_', '').replace(/_/g, ' ');
        }

        const title = document.createElement('span');
        title.className = 'sidebar-history-title';
        title.textContent = displayName;

        item.addEventListener('click', () => {
            document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
            item.classList.add('active');

            loadSessionToChat(sessionFile);
        });

        item.appendChild(title);
        sidebarHistoryList.appendChild(item);
    });
}