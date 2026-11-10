import { loadSessionToChat } from '../chatHandler.js';
import { syncCodingModeConfig } from './codingModeSync.js';
import { appContext } from '../../appContext.js';

export async function openCodingSessionWorkspace(sessionFile, onUpdate) {
    const overviewPage = document.getElementById('coding-overview-page');
    const workspacePage = document.getElementById('coding-workspace-page');
    if (!overviewPage || !workspacePage) return;

    // Kiểm tra tính hợp lệ của tệp phiên vật lý trước khi nạp
    const sessionData = await window.electronAPI.loadHistorySession(sessionFile);
    if (!sessionData) {
        alert(`Phiên làm việc '${sessionFile}' không hợp lệ hoặc tệp đã bị xóa.`);
        const sendBtn = document.getElementById('coding-send-button');
        const chatInput = document.getElementById('coding-chat-input');
        if (sendBtn) sendBtn.setAttribute('disabled', 'true');
        if (chatInput) chatInput.setAttribute('disabled', 'true');
        if (typeof onUpdate === 'function') {
            await onUpdate('coding');
        }
        return;
    }

    overviewPage.style.display = 'none';
    workspacePage.style.display = 'flex';

    appContext.setActiveFilename(sessionFile);
    appContext.setLastCodingFilename(sessionFile);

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

    await syncCodingModeConfig(true, meta.allowedDir || '');

    if (backBtn && !backBtn._hasListener) {
        backBtn._hasListener = true;
        backBtn.addEventListener('click', async () => {
            workspacePage.style.display = 'none';
            overviewPage.style.display = 'flex';
            await syncCodingModeConfig(false, '');
            if (typeof onUpdate === 'function') onUpdate('coding');
        });
    }

    if (browseDirBtn && !browseDirBtn._hasListener) {
        browseDirBtn._hasListener = true;
        browseDirBtn.addEventListener('click', async () => {
            if (window.electronAPI && typeof window.electronAPI.selectDirectory === 'function') {
                const dir = await window.electronAPI.selectDirectory();
                if (dir && allowedDirInput) {
                    allowedDirInput.value = dir;
                }
            }
        });
    }

    if (saveMetaBtn && !saveMetaBtn._hasListener) {
        saveMetaBtn._hasListener = true;
        saveMetaBtn.addEventListener('click', async () => {
            const updatedDir = allowedDirInput ? allowedDirInput.value : '';
            const updatedPrompt = systemPromptInput ? systemPromptInput.value : '';
            const updatedNote = notesInput ? notesInput.value : '';
            const currentTitle = activeTitle ? activeTitle.textContent : '';

            if (window.electronAPI && typeof window.electronAPI.updateWorkspaceSettings === 'function') {
                await window.electronAPI.updateWorkspaceSettings({
                    filename: sessionFile,
                    coding_mode_active: true,
                    workspace_path: updatedDir,
                    systemPrompt: updatedPrompt,
                    allowedDir: updatedDir,
                    note: updatedNote,
                    title: currentTitle
                });
            } else {
                await window.electronAPI.updateCodingMetadata({
                    filename: sessionFile,
                    systemPrompt: updatedPrompt,
                    allowedDir: updatedDir,
                    note: updatedNote
                });
                await syncCodingModeConfig(true, updatedDir);
            }

            saveMetaBtn.textContent = 'Saved!';
            setTimeout(() => { saveMetaBtn.textContent = 'Save Settings'; }, 1500);
        });
    }

    // Nạp lịch sử turn vào giao diện chat
    await loadSessionToChat(sessionFile, true);

    const subTabs = document.querySelectorAll('.coding-tab-sub-btn');
    subTabs.forEach(tab => {
        if (tab._hasListener) return;
        tab._hasListener = true;
        tab.addEventListener('click', () => {
            subTabs.forEach(t => {
                t.classList.remove('active');
                t.style.borderBottom = 'none';
                t.style.fontWeight = 'normal';
                t.style.color = 'var(--text-muted)';
            });
            tab.classList.add('active');
            tab.style.borderBottom = '2px solid var(--accent-primary)';
            tab.style.fontWeight = 'bold';
            tab.style.color = 'var(--text-normal)';

            const target = tab.dataset.subtab;
            document.querySelectorAll('.coding-subtab-content').forEach(c => c.style.display = 'none');
            const targetEl = document.getElementById(`coding-subtab-${target}`);
            if (targetEl) targetEl.style.display = 'flex';
        });
    });
}