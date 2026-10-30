import { switchToNewChatScreen } from '../chat/chatState.js';
import { openCodingSessionWorkspace } from './codingWorkspace.js';
import { appContext } from '../../appContext.js';

async function confirmAsync(message) {
    if (window.electronAPI && typeof window.electronAPI.showConfirmDialog === 'function') {
        return window.electronAPI.showConfirmDialog({ message });
    }
    return confirm(message);
}

function restoreChatInputFocus() {
    setTimeout(() => {
        const input = document.getElementById('coding-chat-input');
        if (input) {
            input.blur();
            input.focus();
        }
    }, 100);
}

export async function createNewCodingSession(indexData, onUpdate) {
    const res = await window.electronAPI.createCodingSession({ title: "New Coding Session" });
    if (res && res.success) {
        if (typeof onUpdate === 'function') {
            await onUpdate('coding');
        }
        await openCodingSessionWorkspace(res.filename, onUpdate);
    }
}

export function renderCodingCardsView(indexData, onUpdate) {
    const cardsContainer = document.getElementById('coding-cards-container');
    const newCodingBtn = document.getElementById('new-coding-session-btn');

    if (newCodingBtn && !newCodingBtn._hasListener) {
        newCodingBtn._hasListener = true;
        newCodingBtn.addEventListener('click', async () => {
            await createNewCodingSession(indexData, onUpdate);
        });
    }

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
        let clone = tmpl ? tmpl.content.cloneNode(true) : null;
        let cardEl;

        if (clone) {
            cardEl = clone.querySelector('.coding-card') || clone.firstElementChild;
        } else {
            cardEl = document.createElement('div');
            cardEl.className = 'coding-card';
            cardEl.innerHTML = `
                <h3 class="coding-card-title"></h3>
                <span class="coding-card-date"></span>
                <p class="coding-card-dir"></p>
                <p class="coding-card-note"></p>
                <div style="display:flex; gap:8px; margin-top:10px;">
                    <button class="btn-open-coding sidebar-button primary" style="flex:1;">Open Studio</button>
                    <button class="btn-delete-coding turn-btn">🗑</button>
                </div>
            `;
        }

        const titleEl = cardEl.querySelector('.coding-card-title');
        const dateEl = cardEl.querySelector('.coding-card-date');
        const dirEl = cardEl.querySelector('.coding-card-dir');
        const noteEl = cardEl.querySelector('.coding-card-note');
        const openBtn = cardEl.querySelector('.btn-open-coding');
        const deleteBtn = cardEl.querySelector('.btn-delete-coding');

        if (titleEl) titleEl.textContent = meta.title || file.replace('.json', '');
        if (dateEl) dateEl.textContent = meta.lastEdited ? new Date(meta.lastEdited).toLocaleDateString() : 'Recently';
        if (dirEl) dirEl.textContent = meta.allowedDir ? `📁 ${meta.allowedDir}` : '📁 No directory set';
        if (noteEl) noteEl.textContent = meta.note || 'No notes provided.';

        if (openBtn) openBtn.addEventListener('click', () => openCodingSessionWorkspace(file, onUpdate));
        if (deleteBtn) deleteBtn.addEventListener('click', async () => {
            const confirmed = await confirmAsync("Delete this coding session?");
            if (confirmed) {
                const wasActiveSession = appContext.getActiveFilename() === file;
                await window.electronAPI.deleteHistorySession(file);
                if (wasActiveSession) {
                    appContext.setActiveFilename(null);
                    switchToNewChatScreen();
                    restoreChatInputFocus();
                }
                if (typeof onUpdate === 'function') onUpdate('coding');
            }
        });

        cardsContainer.appendChild(cardEl);
    });
}