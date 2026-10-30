import { loadSessionToChat } from '../chatHandler.js';
import { switchToNewChatScreen } from '../chat/chatState.js';
import { setupItemDragEvents } from './dragDrop.js';
import { moveSessionToDestination } from './moveOps.js';
import { syncCodingModeConfig } from './codingModeSync.js';
import { openCodingSessionWorkspace } from './codingWorkspace.js';
import { appContext } from '../../appContext.js';

async function confirmAsync(message) {
    if (window.electronAPI && typeof window.electronAPI.showConfirmDialog === 'function') {
        return window.electronAPI.showConfirmDialog({ message });
    }
    return confirm(message);
}

function restoreChatInputFocus(currentMode) {
    setTimeout(() => {
        const input = currentMode === 'coding' ? document.getElementById('coding-chat-input') : document.getElementById('chat-input');
        if (input) {
            input.blur();
            input.focus();
        }
    }, 100);
}

export function createHistoryItem(sessionFile, indexData, currentMode, onUpdate) {
    const tmpl = document.getElementById('tmpl-history-item');
    const clone = tmpl ? tmpl.content.cloneNode(true) : null;
    const item = clone ? clone.querySelector('.sidebar-history-item') : document.createElement('div');

    item.className = 'sidebar-history-item';
    item.dataset.filename = sessionFile;

    if (appContext.getActiveFilename() === sessionFile) {
        item.classList.add('active');
    }

    let displayName = sessionFile.replace('.json', '');
    if (currentMode === 'coding') {
        displayName = indexData.codingMetadata?.[sessionFile]?.title || indexData.titles?.[sessionFile] || displayName;
    } else {
        displayName = indexData.titles?.[sessionFile] || displayName;
    }

    let title = item.querySelector('.sidebar-history-title');
    if (!title) {
        title = document.createElement('span');
        title.className = 'sidebar-history-title';
        item.appendChild(title);
    }
    title.textContent = displayName;

    const renameBtn = item.querySelector('.btn-rename');
    const deleteBtn = item.querySelector('.btn-delete');
    const moveSelect = item.querySelector('.move-select');

    setupItemDragEvents(item, sessionFile, indexData, currentMode, onUpdate);

    if (renameBtn) {
        renameBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (item.classList.contains('editing-title')) return;
            item.classList.add('editing-title');

            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'rename-input';
            input.value = displayName;

            title.style.display = 'none';
            item.insertBefore(input, item.querySelector('.item-actions') || null);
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
                if (typeof onUpdate === 'function') onUpdate();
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
    }

    if (deleteBtn) {
        deleteBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const confirmed = await confirmAsync(appContext.getString('confirmDeleteChat'));
            if (confirmed) {
                const wasActiveSession = appContext.getActiveFilename() === sessionFile;
                const res = await window.electronAPI.deleteHistorySession(sessionFile);
                if (res.success) {
                    if (wasActiveSession) {
                        switchToNewChatScreen();
                        restoreChatInputFocus(currentMode);
                    }
                    if (typeof onUpdate === 'function') onUpdate();
                }
            }
        });
    }

    const activeFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;

    if (moveSelect) {
        moveSelect.innerHTML = '';

        const defaultOpt = document.createElement('option');
        defaultOpt.value = '';
        defaultOpt.textContent = appContext.getString('moveOption');
        moveSelect.appendChild(defaultOpt);

        const rootOpt = document.createElement('option');
        rootOpt.value = 'root';
        rootOpt.textContent = appContext.getString('rootOption');
        moveSelect.appendChild(rootOpt);

        Object.keys(activeFolders || {}).forEach(f => {
            const folderOpt = document.createElement('option');
            folderOpt.value = f;
            folderOpt.textContent = f;
            moveSelect.appendChild(folderOpt);
        });

        moveSelect.addEventListener('click', e => e.stopPropagation());
        moveSelect.addEventListener('change', async (e) => {
            e.stopPropagation();
            const dest = moveSelect.value;
            if (!dest) return;

            moveSessionToDestination(sessionFile, dest, indexData, currentMode);
            await window.electronAPI.saveHistoryIndex(indexData);
            if (typeof onUpdate === 'function') onUpdate();
        });
    }

    item.addEventListener('click', async () => {
        document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
        if (currentMode === 'coding') {
            await openCodingSessionWorkspace(sessionFile, onUpdate);
        } else {
            await syncCodingModeConfig(false);
            loadSessionToChat(sessionFile, false);
        }
    });

    return item;
}