import { loadSessionToChat } from '../chatHandler.js';
import { syncCodingModeConfig } from './codingModeSync.js';
import { appContext } from '../../appContext.js';

export async function openCodingSessionWorkspace(sessionFile, onUpdate) {
    const overviewPage = document.getElementById('coding-overview-page');
    const workspacePage = document.getElementById('coding-workspace-page');
    if (!overviewPage || !workspacePage) return;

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
        backBtn.addEventListener('click', () => {
            workspacePage.style.display = 'none';
            overviewPage.style.display = 'flex';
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
            await window.electronAPI.updateCodingMetadata({
                filename: sessionFile,
                systemPrompt: systemPromptInput.value,
                allowedDir: updatedDir,
                note: notesInput.value
            });

            await syncCodingModeConfig(true, updatedDir);

            saveMetaBtn.textContent = 'Saved!';
            setTimeout(() => { saveMetaBtn.textContent = 'Save Settings'; }, 1500);
        });
    }

    const codingChatInput = document.getElementById('coding-chat-input');
    const codingSendBtn = document.getElementById('coding-send-button');

    const handleCodingSend = async () => {
        if (!codingChatInput) return;
        const text = codingChatInput.value.trim();
        if (!text) return;

        codingChatInput.value = '';
        codingChatInput.style.height = 'auto';

        if (window.electronAPI && typeof window.electronAPI.sendMessage === 'function') {
            await window.electronAPI.sendMessage({
                text,
                attachments: [],
                filename: sessionFile
            });
        }
    };

    if (codingSendBtn && !codingSendBtn._hasListener) {
        codingSendBtn._hasListener = true;
        codingSendBtn.addEventListener('click', handleCodingSend);
    }

    if (codingChatInput && !codingChatInput._hasListener) {
        codingChatInput._hasListener = true;
        codingChatInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleCodingSend();
            }
        });

        codingChatInput.addEventListener('input', () => {
            codingChatInput.style.height = 'auto';
            codingChatInput.style.height = Math.min(codingChatInput.scrollHeight, 150) + 'px';
        });
    }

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