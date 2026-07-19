import { loadSessionToChat } from './chatHandler.js';

export async function initHistory() {
    const sidebarHistoryList = document.getElementById('sidebar-history-list');
    if (!sidebarHistoryList) return;

    sidebarHistoryList.innerHTML = `<div style="text-align: center; margin: 10px; color: #b9bbbe; font-size: 12px;">${window.getString('loading_past_chats')}</div>`;
    
    const indexData = await window.electronAPI.getHistoryIndex();
    sidebarHistoryList.innerHTML = '';

    const createFolderBtn = document.getElementById('create-folder-button');
    const folderInput = document.getElementById('new-folder-input');
    if (createFolderBtn && folderInput) {
        createFolderBtn.replaceWith(createFolderBtn.cloneNode(true));
        const newBtn = document.getElementById('create-folder-button');
        newBtn.addEventListener('click', async () => {
            const name = folderInput.value.trim();
            if (name) {
                if (!indexData.folders) indexData.folders = {};
                indexData.folders[name] = [];
                await window.electronAPI.saveHistoryIndex(indexData);
                folderInput.value = '';
                initHistory();
            }
        });
    }

    for (const [folderName, files] of Object.entries(indexData.folders || {})) {
        const folderDiv = document.createElement('div');
        folderDiv.className = 'history-folder';
        
        const header = document.createElement('div');
        header.className = 'folder-header';
        
        // Thay thế innerHTML bằng DOM API (textContent) để chống Stored XSS
        const folderSpan = document.createElement('span');
        folderSpan.textContent = `📁 ${folderName}`;
        header.appendChild(folderSpan);
        
        const folderContent = document.createElement('div');
        folderContent.className = 'folder-content';

        files.forEach(file => {
            const item = createHistoryItem(file, indexData);
            folderContent.appendChild(item);
        });

        header.addEventListener('click', (e) => {
            if (e.target.tagName !== 'SELECT' && e.target.tagName !== 'BUTTON') {
                folderDiv.classList.toggle('folder-collapsed');
            }
        });

        folderDiv.appendChild(header);
        folderDiv.appendChild(folderContent);
        sidebarHistoryList.appendChild(folderDiv);
    }

    indexData.root.forEach(file => {
        const item = createHistoryItem(file, indexData);
        sidebarHistoryList.appendChild(item);
    });
}

function createHistoryItem(sessionFile, indexData) {
    const item = document.createElement('div');
    item.className = 'sidebar-history-item';
    item.dataset.filename = sessionFile;

    if (window.currentActiveFilename === sessionFile) {
        item.classList.add('active');
    }

    let displayName = indexData.titles && indexData.titles[sessionFile] 
        ? indexData.titles[sessionFile] 
        : sessionFile.replace('.json', '');

    const title = document.createElement('span');
    title.className = 'sidebar-history-title';
    title.textContent = displayName;

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'action-btn';
    renameBtn.innerHTML = '✏️';
    renameBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const newName = prompt(window.getString('prompt_new_title'), displayName);
        if (newName && newName.trim() !== displayName) {
            const res = await window.electronAPI.renameHistorySession(sessionFile, newName.trim());
            if (res.success) {
                initHistory();
            }
        }
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'action-btn';
    deleteBtn.innerHTML = '🗑️';
    deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm(window.getString('confirm_delete_chat'))) {
            const res = await window.electronAPI.deleteHistorySession(sessionFile);
            if (res.success) {
                initHistory();
            }
        }
    });

    const moveSelect = document.createElement('select');
    moveSelect.className = 'action-btn';
    moveSelect.style.width = '30px';
    moveSelect.innerHTML = `<option value="">${window.getString('move_option')}</option><option value="root">${window.getString('root_option')}</option>`;
    Object.keys(indexData.folders || {}).forEach(f => {
        moveSelect.innerHTML += `<option value="${f}">${f}</option>`;
    });

    moveSelect.addEventListener('click', e => e.stopPropagation());
    moveSelect.addEventListener('change', async (e) => {
        e.stopPropagation();
        const dest = moveSelect.value;
        if (!dest) return;

        indexData.root = indexData.root.filter(f => f !== sessionFile);
        for (const fName in indexData.folders) {
            indexData.folders[fName] = indexData.folders[fName].filter(f => f !== sessionFile);
        }

        if (dest === "root") {
            indexData.root.push(sessionFile);
        } else {
            indexData.folders[dest].push(sessionFile);
        }

        await window.electronAPI.saveHistoryIndex(indexData);
        initHistory();
    });

    actions.appendChild(renameBtn);
    actions.appendChild(deleteBtn);
    actions.appendChild(moveSelect);

    item.appendChild(title);
    item.appendChild(actions);

    item.addEventListener('click', () => {
        document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
        loadSessionToChat(sessionFile);
    });

    return item;
}
