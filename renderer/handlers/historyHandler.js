import { loadSessionToChat } from './chatHandler.js';
import { switchToNewChatScreen } from './chat/chatState.js';

let currentMode = 'chat'; // 'chat' or 'coding'
let draggedElement = null;

export async function initHistory(mode = currentMode) {
    currentMode = mode;
    const sidebarHistoryList = document.getElementById('sidebar-history-list');
    const sectionTitle = document.getElementById('sidebar-section-title');
    if (!sidebarHistoryList) return;

    if (sectionTitle) {
        sectionTitle.textContent = currentMode === 'coding' ? 'Coding Sessions' : 'Past Conversations';
    }

    const indexData = await window.electronAPI.getHistoryIndex();
    
    // Đảm bảo cấu trúc các trường riêng biệt không trùng lặp giữa normal chat và coding mode
    if (!indexData.folders) indexData.folders = {};
    if (!indexData.root) indexData.root = [];
    if (!indexData.codingRoot) indexData.codingRoot = [];
    if (!indexData.codingFolders) indexData.codingFolders = {};
    if (!indexData.codingMetadata) indexData.codingMetadata = {};

    const isCoding = currentMode === 'coding';
    const activeRoot = isCoding ? indexData.codingRoot : indexData.root;
    const activeFolders = isCoding ? indexData.codingFolders : indexData.folders;

    // 0. Quản lý sự kiện nút tạo thư mục theo mode hiện tại
    const createFolderBtn = document.getElementById('create-folder-button');
    const folderInput = document.getElementById('new-folder-input');
    if (createFolderBtn && folderInput && !createFolderBtn._hasListener) {
        createFolderBtn._hasListener = true;
        createFolderBtn.addEventListener('click', async () => {
            const name = folderInput.value.trim();
            if (name) {
                const targetFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;
                if (!targetFolders[name]) targetFolders[name] = [];
                await window.electronAPI.saveHistoryIndex(indexData);
                folderInput.value = '';
                initHistory(currentMode);
            }
        });
    }

    const fragment = document.createDocumentFragment();
    const renderedFiles = new Set();

    // 1. Xây dựng và đồng bộ các Thư mục có hỗ trợ Drag & Drop
    for (const [folderName, files] of Object.entries(activeFolders)) {
        const folderDiv = document.createElement('div');
        folderDiv.className = 'history-folder';
        folderDiv.dataset.foldername = folderName;
        folderDiv.setAttribute('draggable', 'true');
        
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

        // Thiết lập sự kiện Drag & Drop cho Thư mục
        setupFolderDragEvents(folderDiv, folderName, indexData);

        files.forEach(file => {
            if (renderedFiles.has(file)) return;
            renderedFiles.add(file);

            const item = createHistoryItem(file, indexData);
            folderContent.appendChild(item);
        });

        folderDiv.appendChild(header);
        folderDiv.appendChild(folderContent);
        fragment.appendChild(folderDiv);
    }

    // 2. Xây dựng và đồng bộ các Session ở Root
    activeRoot.forEach(file => {
        if (renderedFiles.has(file)) return;
        renderedFiles.add(file);

        const item = createHistoryItem(file, indexData);
        fragment.appendChild(item);
    });

    sidebarHistoryList.innerHTML = '';
    sidebarHistoryList.appendChild(fragment);

    // Kích hoạt lắng nghe vùng thả ở Root Sidebar
    setupRootDropArea(sidebarHistoryList, indexData);

    // Nếu ở chế độ Coding, render thêm danh sách thẻ Area (2)
    if (isCoding) {
        renderCodingCardsView(indexData);
    }
}

function createHistoryItem(sessionFile, indexData) {
    const tmpl = document.getElementById('tmpl-history-item');
    const clone = tmpl.content.cloneNode(true);
    const item = clone.querySelector('.sidebar-history-item');

    item.dataset.filename = sessionFile;

    if (window.currentActiveFilename === sessionFile) {
        item.classList.add('active');
    }

    let displayName = sessionFile.replace('.json', '');
    if (currentMode === 'coding') {
        displayName = indexData.codingMetadata?.[sessionFile]?.title || indexData.titles?.[sessionFile] || displayName;
    } else {
        displayName = indexData.titles?.[sessionFile] || displayName;
    }

    const title = item.querySelector('.sidebar-history-title');
    title.textContent = displayName;

    const renameBtn = item.querySelector('.btn-rename');
    const deleteBtn = item.querySelector('.btn-delete');
    const moveSelect = item.querySelector('.move-select');

    // Thiết lập Drag & Drop cho Session Item
    setupItemDragEvents(item, sessionFile, indexData);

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
                if (currentMode === 'coding') {
                    await window.electronAPI.updateCodingMetadata({ filename: sessionFile, title: newName });
                } else {
                    await window.electronAPI.renameHistorySession(sessionFile, newName);
                }
            }
            input.remove();
            title.style.display = '';
            item.classList.remove('editing-title');
            initHistory(currentMode);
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
                if (window.currentActiveFilename === sessionFile) {
                    switchToNewChatScreen();
                }
                initHistory(currentMode);
            }
        }
    });

    const activeFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;
    moveSelect.innerHTML = `<option value="">${window.getString('moveOption')}</option><option value="root">${window.getString('rootOption')}</option>`;
    Object.keys(activeFolders || {}).forEach(f => {
        moveSelect.innerHTML += `<option value="${f}">${f}</option>`;
    });

    moveSelect.addEventListener('click', e => e.stopPropagation());
    moveSelect.addEventListener('change', async (e) => {
        e.stopPropagation();
        const dest = moveSelect.value;
        if (!dest) return;

        moveSessionToDestination(sessionFile, dest, indexData);
        await window.electronAPI.saveHistoryIndex(indexData);
        initHistory(currentMode);
    });

    item.addEventListener('click', () => {
        document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
        if (currentMode === 'coding') {
            openCodingSessionWorkspace(sessionFile);
        } else {
            loadSessionToChat(sessionFile);
        }
    });

    return item;
}

// === BỘ XỬ LÝ DRAG & DROP SẮP XẾP VÀ DỌN RÁC THƯ MỤC ===
function setupItemDragEvents(item, filename, indexData) {
    item.addEventListener('dragstart', (e) => {
        draggedElement = { type: 'item', id: filename };
        e.dataTransfer.setData('text/plain', JSON.stringify(draggedElement));
        item.style.opacity = '0.5';
    });

    item.addEventListener('dragend', () => {
        item.style.opacity = '1';
        draggedElement = null;
    });

    item.addEventListener('dragover', (e) => {
        e.preventDefault();
        item.style.borderTop = '2px solid #2f80ed';
    });

    item.addEventListener('dragleave', () => {
        item.style.borderTop = '';
    });

    item.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        item.style.borderTop = '';

        if (!draggedElement || draggedElement.type !== 'item' || draggedElement.id === filename) return;

        const targetFile = filename;
        const sourceFile = draggedElement.id;

        reorderSessions(sourceFile, targetFile, indexData);
        await window.electronAPI.saveHistoryIndex(indexData);
        initHistory(currentMode);
    });
}

function setupFolderDragEvents(folderDiv, folderName, indexData) {
    folderDiv.addEventListener('dragstart', (e) => {
        if (e.target !== folderDiv) return;
        draggedElement = { type: 'folder', id: folderName };
        e.dataTransfer.setData('text/plain', JSON.stringify(draggedElement));
        folderDiv.style.opacity = '0.5';
    });

    folderDiv.addEventListener('dragend', () => {
        folderDiv.style.opacity = '1';
        draggedElement = null;
    });

    folderDiv.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        folderDiv.style.border = '2px dashed #2f80ed';
    });

    folderDiv.addEventListener('dragleave', () => {
        folderDiv.style.border = '';
    });

    folderDiv.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        folderDiv.style.border = '';

        if (!draggedElement) return;

        if (draggedElement.type === 'item') {
            moveSessionToDestination(draggedElement.id, folderName, indexData);
        } else if (draggedElement.type === 'folder' && draggedElement.id !== folderName) {
            reorderFolders(draggedElement.id, folderName, indexData);
        }

        await window.electronAPI.saveHistoryIndex(indexData);
        initHistory(currentMode);
    });
}

function setupRootDropArea(container, indexData) {
    container.addEventListener('dragover', (e) => {
        e.preventDefault();
    });

    container.addEventListener('drop', async (e) => {
        if (e.target !== container) return;
        e.preventDefault();

        if (draggedElement && draggedElement.type === 'item') {
            moveSessionToDestination(draggedElement.id, 'root', indexData);
            await window.electronAPI.saveHistoryIndex(indexData);
            initHistory(currentMode);
        }
    });
}

function moveSessionToDestination(filename, dest, indexData) {
    const activeRoot = currentMode === 'coding' ? indexData.codingRoot : indexData.root;
    const activeFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;

    // Xóa vị trí cũ
    const rootIdx = activeRoot.indexOf(filename);
    if (rootIdx !== -1) activeRoot.splice(rootIdx, 1);

    for (const fName in activeFolders) {
        activeFolders[fName] = activeFolders[fName].filter(f => f !== filename);
    }

    // Thêm vị trí mới
    if (dest === 'root') {
        activeRoot.push(filename);
    } else if (activeFolders[dest]) {
        activeFolders[dest].push(filename);
    }
}

function reorderSessions(sourceFile, targetFile, indexData) {
    const activeRoot = currentMode === 'coding' ? indexData.codingRoot : indexData.root;
    const activeFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;

    let sourceList = null;
    let targetList = null;

    if (activeRoot.includes(sourceFile)) sourceList = activeRoot;
    if (activeRoot.includes(targetFile)) targetList = activeRoot;

    for (const fName in activeFolders) {
        if (activeFolders[fName].includes(sourceFile)) sourceList = activeFolders[fName];
        if (activeFolders[fName].includes(targetFile)) targetList = activeFolders[fName];
    }

    if (sourceList && targetList) {
        const sIdx = sourceList.indexOf(sourceFile);
        if (sIdx !== -1) sourceList.splice(sIdx, 1);

        const tIdx = targetList.indexOf(targetFile);
        if (tIdx !== -1) targetList.splice(tIdx, 0, sourceFile);
    }
}

function reorderFolders(sourceFolder, targetFolder, indexData) {
    const activeFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;
    const keys = Object.keys(activeFolders);
    const sIdx = keys.indexOf(sourceFolder);
    const tIdx = keys.indexOf(targetFolder);

    if (sIdx !== -1 && tIdx !== -1) {
        const reordered = {};
        keys.splice(sIdx, 1);
        keys.splice(tIdx, 0, sourceFolder);
        keys.forEach(k => {
            reordered[k] = activeFolders[k];
        });
        if (currentMode === 'coding') {
            indexData.codingFolders = reordered;
        } else {
            indexData.folders = reordered;
        }
    }
}

// === HÀM VẼ KHU VỰC THẺ KHÔNG GIAN LẬP TRÌNH AREA (2) ===
function renderCodingCardsView(indexData) {
    const cardsContainer = document.getElementById('coding-cards-container');
    if (!cardsContainer) return;

    cardsContainer.innerHTML = '';
    const metadata = indexData.codingMetadata || {};
    const codingFiles = [...(indexData.codingRoot || [])];

    Object.values(indexData.codingFolders || {}).forEach(fList => {
        codingFiles.push(...fList);
    });

    if (codingFiles.length === 0) {
        cardsContainer.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 40px; color: #888;">No coding sessions created yet. Click "＋ New Coding Session" to get started.</div>`;
        return;
    }

    const tmpl = document.getElementById('tmpl-coding-card');
    codingFiles.forEach(file => {
        const meta = metadata[file] || {};
        const clone = tmpl.content.cloneNode(true);

        const titleEl = clone.querySelector('.coding-card-title');
        const dateEl = clone.querySelector('.coding-card-date');
        const dirEl = clone.querySelector('.coding-card-dir');
        const noteEl = clone.querySelector('.coding-card-note');
        const openBtn = clone.querySelector('.btn-open-coding');
        const deleteBtn = clone.querySelector('.btn-delete-coding');

        titleEl.textContent = meta.title || file.replace('.json', '');
        dateEl.textContent = meta.lastEdited ? new Date(meta.lastEdited).toLocaleDateString() : 'Recently';
        dirEl.textContent = meta.allowedDir ? `📁 ${meta.allowedDir}` : '📁 No directory set';
        noteEl.textContent = meta.note || 'No notes provided.';

        openBtn.addEventListener('click', () => openCodingSessionWorkspace(file));
        deleteBtn.addEventListener('click', async () => {
            if (confirm("Delete this coding session?")) {
                await window.electronAPI.deleteHistorySession(file);
                initHistory('coding');
            }
        });

        cardsContainer.appendChild(clone);
    });
}

// === HÀM MỞ GIAO DIỆN KHÔNG GIAN AI STUDIO DÀNH CHO CODING SESSION ===
export async function openCodingSessionWorkspace(sessionFile) {
    const overviewPage = document.getElementById('coding-overview-page');
    const workspacePage = document.getElementById('coding-workspace-page');
    if (!overviewPage || !workspacePage) return;

    overviewPage.style.display = 'none';
    workspacePage.style.display = 'flex';

    window.currentActiveFilename = sessionFile;

    const indexData = await window.electronAPI.getHistoryIndex();
    const meta = indexData.codingMetadata?.[sessionFile] || {};

    const activeTitle = document.getElementById('coding-active-title');
    const systemPromptInput = document.getElementById('coding-system-prompt');
    const allowedDirInput = document.getElementById('coding-allowed-dir');
    const notesInput = document.getElementById('coding-session-notes');
    const backBtn = document.getElementById('coding-back-btn');
    const saveMetaBtn = document.getElementById('coding-save-meta-btn');
    const browseDirBtn = document.getElementById('coding-browse-dir-btn');

    if (activeTitle) activeTitle.textContent = meta.title || sessionFile.replace('.json', '');
    if (systemPromptInput) systemPromptInput.value = meta.systemPrompt || '';
    if (allowedDirInput) allowedDirInput.value = meta.allowedDir || '';
    if (notesInput) notesInput.value = meta.note || '';

    if (backBtn && !backBtn._hasListener) {
        backBtn._hasListener = true;
        backBtn.addEventListener('click', () => {
            workspacePage.style.display = 'none';
            overviewPage.style.display = 'flex';
            initHistory('coding');
        });
    }

    if (browseDirBtn && !browseDirBtn._hasListener) {
        browseDirBtn._hasListener = true;
        browseDirBtn.addEventListener('click', async () => {
            if (window.electronAPI && typeof window.electronAPI.selectDirectory === 'function') {
                const dir = await window.electronAPI.selectDirectory();
                if (dir && allowedDirInput) allowedDirInput.value = dir;
            }
        });
    }

    if (saveMetaBtn && !saveMetaBtn._hasListener) {
        saveMetaBtn._hasListener = true;
        saveMetaBtn.addEventListener('click', async () => {
            await window.electronAPI.updateCodingMetadata({
                filename: sessionFile,
                systemPrompt: systemPromptInput.value,
                allowedDir: allowedDirInput.value,
                note: notesInput.value
            });
            saveMetaBtn.textContent = 'Saved!';
            setTimeout(() => { saveMetaBtn.textContent = 'Save Settings'; }, 1500);
        });
    }

    // Nạp lịch sử chat vào cửa sổ không gian Coding Studio
    await window.electronAPI.loadHistorySession(sessionFile);
    
    // Tab sub-navigation trong Workspace (Chat Stream vs Preview View)
    const subTabs = document.querySelectorAll('.coding-tab-sub-btn');
    subTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            subTabs.forEach(t => {
                t.classList.remove('active');
                t.style.borderBottom = 'none';
                t.style.fontWeight = 'normal';
            });
            tab.classList.add('active');
            tab.style.borderBottom = '2px solid #2f80ed';
            tab.style.fontWeight = 'bold';

            const target = tab.dataset.subtab;
            document.querySelectorAll('.coding-subtab-content').forEach(c => c.style.display = 'none');
            const targetEl = document.getElementById(`coding-subtab-${target}`);
            if (targetEl) targetEl.style.display = 'flex';
        });
    });
}
