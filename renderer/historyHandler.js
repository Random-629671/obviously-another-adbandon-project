import { loadSessionToChat } from './chatHandler.js';

export async function initHistory() {
    const sidebarHistoryList = document.getElementById('sidebar-history-list');
    if (!sidebarHistoryList) return;

    const indexData = await window.electronAPI.getHistoryIndex();

    // 1. Quản lý sự kiện nút tạo thư mục duy nhất (Ngăn chặn Memory Leak)
    const createFolderBtn = document.getElementById('create-folder-button');
    const folderInput = document.getElementById('new-folder-input');
    if (createFolderBtn && folderInput && !createFolderBtn._hasListener) {
        createFolderBtn._hasListener = true;
        createFolderBtn.addEventListener('click', async () => {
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

    // 2. DOM Reconciliation: Thu thập các node DOM hiện tại để tái sử dụng
    const existingItems = new Map();
    sidebarHistoryList.querySelectorAll('.sidebar-history-item').forEach(item => {
        const filename = item.dataset.filename;
        if (filename) {
            existingItems.set(filename, item);
        }
    });

    const existingFolders = new Map();
    sidebarHistoryList.querySelectorAll('.history-folder').forEach(folder => {
        const folderNameHeader = folder.querySelector('.folder-header span');
        if (folderNameHeader) {
            const folderName = folderNameHeader.textContent.replace('📁 ', '').trim();
            existingFolders.set(folderName, folder);
        }
    });

    const fragment = document.createDocumentFragment();
    const renderedFiles = new Set();
    const activeItemsInNewData = new Set();
    const activeFoldersInNewData = new Set();

    // 3. Xây dựng và đồng bộ các Thư mục
    for (const [folderName, files] of Object.entries(indexData.folders || {})) {
        activeFoldersInNewData.add(folderName);
        let folderDiv = existingFolders.get(folderName);

        if (!folderDiv) {
            folderDiv = document.createElement('div');
            folderDiv.className = 'history-folder';
            
            const header = document.createElement('div');
            header.className = 'folder-header';
            
            const folderSpan = document.createElement('span');
            folderSpan.textContent = `📁 ${folderName}`;
            header.appendChild(folderSpan);
            
            const folderContent = document.createElement('div');
            folderContent.className = 'folder-content';

            header.addEventListener('click', (e) => {
                if (e.target.tagName !== 'SELECT' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') {
                    folderDiv.classList.toggle('folder-collapsed');
                }
            });

            folderDiv.appendChild(header);
            folderDiv.appendChild(folderContent);
        }

        const folderContent = folderDiv.querySelector('.folder-content');
        const folderFragment = document.createDocumentFragment();

        files.forEach(file => {
            if (renderedFiles.has(file)) return;
            renderedFiles.add(file);
            activeItemsInNewData.add(file);

            let item = existingItems.get(file);
            if (item) {
                // Tái cấu trúc class active thời gian thực
                if (window.currentActiveFilename === file) {
                    item.classList.add('active');
                } else {
                    item.classList.remove('active');
                }
                // Đồng bộ tiêu đề session mới nếu có thay đổi
                const displayName = indexData.titles && indexData.titles[file] 
                    ? indexData.titles[file] 
                    : file.replace('.json', '');
                const titleSpan = item.querySelector('.sidebar-history-title');
                if (titleSpan && titleSpan.textContent !== displayName) {
                    titleSpan.textContent = displayName;
                }
            } else {
                item = createHistoryItem(file, indexData);
            }
            folderFragment.appendChild(item);
        });

        // Loại bỏ các phần tử con cũ không còn trong folder
        Array.from(folderContent.children).forEach(child => {
            const filename = child.dataset.filename;
            if (filename && !files.includes(filename)) {
                child.remove();
            }
        });

        folderContent.appendChild(folderFragment);
        fragment.appendChild(folderDiv);
    }

    // 4. Xây dựng và đồng bộ các Session nằm ở Root
    indexData.root.forEach(file => {
        if (renderedFiles.has(file)) return;
        renderedFiles.add(file);
        activeItemsInNewData.add(file);

        let item = existingItems.get(file);
        if (item) {
            if (window.currentActiveFilename === file) {
                item.classList.add('active');
            } else {
                item.classList.remove('active');
            }
            const displayName = indexData.titles && indexData.titles[file] 
                ? indexData.titles[file] 
                : file.replace('.json', '');
            const titleSpan = item.querySelector('.sidebar-history-title');
            if (titleSpan && titleSpan.textContent !== displayName) {
                titleSpan.textContent = displayName;
            }
        } else {
            item = createHistoryItem(file, indexData);
        }
        fragment.appendChild(item);
    });

    // 5. Cưỡng chế thu hồi và xóa bỏ các node DOM mồ côi (Prevent Memory Leak)
    existingItems.forEach((item, filename) => {
        if (!activeItemsInNewData.has(filename)) {
            item.remove();
        }
    });

    existingFolders.forEach((folder, folderName) => {
        if (!activeFoldersInNewData.has(folderName)) {
            folder.remove();
        }
    });

    sidebarHistoryList.innerHTML = '';
    sidebarHistoryList.appendChild(fragment);
}

function createHistoryItem(sessionFile, indexData) {
    const tmpl = document.getElementById('tmpl-history-item');
    const clone = tmpl.content.cloneNode(true);
    const item = clone.querySelector('.sidebar-history-item');

    item.dataset.filename = sessionFile;

    if (window.currentActiveFilename === sessionFile) {
        item.classList.add('active');
    }

    let displayName = indexData.titles && indexData.titles[sessionFile] 
        ? indexData.titles[sessionFile] 
        : sessionFile.replace('.json', '');

    const title = item.querySelector('.sidebar-history-title');
    title.textContent = displayName;

    const renameBtn = item.querySelector('.btn-rename');
    const deleteBtn = item.querySelector('.btn-delete');
    const moveSelect = item.querySelector('.move-select');

    renameBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        
        if (item.classList.contains('editing-title')) return;
        item.classList.add('editing-title');

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'rename-input';
        input.value = displayName;
        
        title.style.display = 'none';
        item.insertBefore(input, item.querySelector('.item-actions'));
        input.focus();
        input.select();

        const saveRename = async () => {
            const newName = input.value.trim();
            if (newName && newName !== displayName) {
                const res = await window.electronAPI.renameHistorySession(sessionFile, newName);
                if (res.success) {
                    displayName = newName;
                    title.textContent = newName;
                }
            }
            input.remove();
            title.style.display = '';
            item.classList.remove('editing-title');
            initHistory();
        };

        input.addEventListener('keydown', async (evt) => {
            if (evt.key === 'Enter') {
                evt.preventDefault();
                await saveRename();
            } else if (evt.key === 'Escape') {
                evt.preventDefault();
                input.remove();
                title.style.display = '';
                item.classList.remove('editing-title');
            }
        });

        input.addEventListener('blur', async () => {
            await saveRename();
        });
        
        input.addEventListener('click', (evt) => evt.stopPropagation());
    });

    deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm(window.getString('confirmDeleteChat'))) {
            const res = await window.electronAPI.deleteHistorySession(sessionFile);
            if (res.success) {
                initHistory();
            }
        }
    });

    moveSelect.innerHTML = `<option value="">${window.getString('moveOption')}</option><option value="root">${window.getString('rootOption')}</option>`;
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

    item.addEventListener('click', () => {
        document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
        loadSessionToChat(sessionFile);
    });

    return item;
}
