export function moveSessionToDestination(filename, dest, indexData, currentMode) {
    const activeRoot = currentMode === 'coding' ? indexData.codingRoot : indexData.root;
    const activeFolders = currentMode === 'coding' ? indexData.codingFolders : indexData.folders;

    const rootIdx = activeRoot.indexOf(filename);
    if (rootIdx !== -1) activeRoot.splice(rootIdx, 1);

    for (const fName in activeFolders) {
        activeFolders[fName] = activeFolders[fName].filter(f => f !== filename);
    }

    if (dest === 'root') {
        activeRoot.push(filename);
    } else if (activeFolders[dest]) {
        activeFolders[dest].push(filename);
    }
}

export function reorderSessions(sourceFile, targetFile, indexData, currentMode) {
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

export function reorderFolders(sourceFolder, targetFolder, indexData, currentMode) {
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