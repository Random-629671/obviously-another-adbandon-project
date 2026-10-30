import { appContext, getString } from '../../appContext.js';
import { chatState, setStreamingState } from './chatState.js';
import { initHistory } from '../historyHandler.js';
import { loadSessionToChat } from './messageRenderer.js';

function pruneDomFromIndex(cutoffIndex) {
    if (typeof cutoffIndex !== 'number' || isNaN(cutoffIndex) || cutoffIndex < 0) return;

    const allIndexedElements = document.querySelectorAll('[data-index]');
    allIndexedElements.forEach((el) => {
        const idx = parseInt(el.dataset.index, 10);
        if (!isNaN(idx) && idx >= cutoffIndex) {
            el.remove();
        }
    });

    chatState.wrappingbubble = null;
    chatState.streamingBubble = null;
}

export function setupChatActions() {
    appContext.setChatActions({
        rerun: async (index) => {
            const filename = appContext.getActiveFilename();
            if (!filename || typeof index !== 'number' || isNaN(index) || index < 0) return;

            try {
                setStreamingState(true);

                const clickedMsgEl = document.querySelector(`.message[data-index="${index}"]`);
                let localCutoff = index;

                if (clickedMsgEl) {
                    if (clickedMsgEl.classList.contains('user')) {
                        localCutoff = index + 1;
                    } else {
                        let prevEl = clickedMsgEl.previousElementSibling;
                        let foundUserIdx = -1;
                        while (prevEl) {
                            if (prevEl.classList && prevEl.classList.contains('user') && prevEl.dataset && prevEl.dataset.index !== undefined) {
                                const parsed = parseInt(prevEl.dataset.index, 10);
                                if (!isNaN(parsed)) {
                                    foundUserIdx = parsed;
                                    break;
                                }
                            }
                            prevEl = prevEl.previousElementSibling;
                        }
                        localCutoff = foundUserIdx !== -1 ? foundUserIdx + 1 : index;
                    }
                }

                pruneDomFromIndex(localCutoff);
                appContext.setActiveSessionTurnsCount(localCutoff);

                const res = await window.electronAPI.rerunTurn({ filename, index });
                if (!res || !res.success) {
                    console.warn('[sessionNavigation] Backend rerun failed or aborted:', res?.error);
                    setStreamingState(false);
                    await loadSessionToChat(filename);
                }
            } catch (err) {
                console.error('[sessionNavigation] Error during rerun execution:', err);
                setStreamingState(false);
                await loadSessionToChat(filename);
            }
        },
        delete: async (index) => {
            const filename = appContext.getActiveFilename();
            if (!filename || typeof index !== 'number' || isNaN(index) || index < 0) return;
            if (confirm(getString('confirmDeleteTurn') || 'Bạn có chắc chắn muốn xóa lượt hội thoại này?')) {
                const res = await window.electronAPI.deleteTurn({ filename, index });
                if (res?.success) {
                    await loadSessionToChat(filename);
                }
            }
        },
        branch: async (index) => {
            const filename = appContext.getActiveFilename();
            if (!filename || typeof index !== 'number' || isNaN(index) || index < 0) return;
            const res = await window.electronAPI.branchSession({ filename, index });
            if (res?.success) {
                await initHistory();
                await loadSessionToChat(res.filename);
            }
        }
    });
}