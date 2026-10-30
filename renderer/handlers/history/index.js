import { renderSidebarHistoryList } from './sidebarList.js';
import { renderCodingCardsView, createNewCodingSession } from './codingCards.js';
import { openCodingSessionWorkspace } from './codingWorkspace.js';

let currentMode = 'chat';

export async function initHistory(mode = currentMode) {
    currentMode = mode;
    const sidebarHistoryList = document.getElementById('sidebar-history-list');
    const sectionTitle = document.getElementById('sidebar-section-title');
    if (!sidebarHistoryList) return;

    if (sectionTitle) {
        sectionTitle.textContent = currentMode === 'coding' ? 'Coding Sessions' : 'Past Conversations';
    }

    const indexData = await window.electronAPI.getHistoryIndex();

    if (!indexData.folders) indexData.folders = {};
    if (!indexData.root) indexData.root = [];
    if (!indexData.codingRoot) indexData.codingRoot = [];
    if (!indexData.codingFolders) indexData.codingFolders = {};
    if (!indexData.codingMetadata) indexData.codingMetadata = {};

    const isCoding = currentMode === 'coding';

    const codingFilesSet = new Set([
        ...(indexData.codingRoot || []),
        ...Object.values(indexData.codingFolders || {}).flat(),
        ...Object.keys(indexData.codingMetadata || {})
    ]);

    let activeRoot = [];
    let activeFolders = {};

    if (isCoding) {
        activeRoot = indexData.codingRoot || [];
        activeFolders = indexData.codingFolders || {};
    } else {
        activeRoot = (indexData.root || []).filter(f => !codingFilesSet.has(f));
        for (const [fName, fList] of Object.entries(indexData.folders || {})) {
            activeFolders[fName] = fList.filter(f => !codingFilesSet.has(f));
        }
    }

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

    renderSidebarHistoryList({
        container: sidebarHistoryList,
        activeFolders,
        activeRoot,
        indexData,
        currentMode,
        onUpdate: () => initHistory(currentMode)
    });

    if (isCoding) {
        renderCodingCardsView(indexData, initHistory);
    }
}

export { openCodingSessionWorkspace, createNewCodingSession };