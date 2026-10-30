import { createHistoryItem } from './historyItem.js';
import { setupFolderDragEvents, setupRootDropArea } from './dragDrop.js';

export function renderSidebarHistoryList({ container, activeFolders, activeRoot, indexData, currentMode, onUpdate }) {
    if (!container) return;

    const fragment = document.createDocumentFragment();
    const renderedFiles = new Set();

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

        setupFolderDragEvents(folderDiv, folderName, indexData, currentMode, onUpdate);

        files.forEach(file => {
            if (renderedFiles.has(file)) return;
            renderedFiles.add(file);

            const item = createHistoryItem(file, indexData, currentMode, onUpdate);
            folderContent.appendChild(item);
        });

        folderDiv.appendChild(header);
        folderDiv.appendChild(folderContent);
        fragment.appendChild(folderDiv);
    }

    activeRoot.forEach(file => {
        if (renderedFiles.has(file)) return;
        renderedFiles.add(file);

        const item = createHistoryItem(file, indexData, currentMode, onUpdate);
        fragment.appendChild(item);
    });

    container.innerHTML = '';
    container.appendChild(fragment);

    setupRootDropArea(container, indexData, currentMode, onUpdate);
}