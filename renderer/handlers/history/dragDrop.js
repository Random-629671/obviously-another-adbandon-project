import { moveSessionToDestination, reorderSessions, reorderFolders } from './moveOps.js';

let draggedElement = null;

export function setupItemDragEvents(item, filename, indexData, currentMode, onUpdate) {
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

        reorderSessions(sourceFile, targetFile, indexData, currentMode);
        await window.electronAPI.saveHistoryIndex(indexData);
        if (typeof onUpdate === 'function') onUpdate();
    });
}

export function setupFolderDragEvents(folderDiv, folderName, indexData, currentMode, onUpdate) {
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
            moveSessionToDestination(draggedElement.id, folderName, indexData, currentMode);
        } else if (draggedElement.type === 'folder' && draggedElement.id !== folderName) {
            reorderFolders(draggedElement.id, folderName, indexData, currentMode);
        }

        await window.electronAPI.saveHistoryIndex(indexData);
        if (typeof onUpdate === 'function') onUpdate();
    });
}

export function setupRootDropArea(container, indexData, currentMode, onUpdate) {
    container.addEventListener('dragover', (e) => {
        e.preventDefault();
    });

    container.addEventListener('drop', async (e) => {
        if (e.target !== container) return;
        e.preventDefault();

        if (draggedElement && draggedElement.type === 'item') {
            moveSessionToDestination(draggedElement.id, 'root', indexData, currentMode);
            await window.electronAPI.saveHistoryIndex(indexData);
            if (typeof onUpdate === 'function') onUpdate();
        }
    });
}