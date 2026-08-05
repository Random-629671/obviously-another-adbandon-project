import { setStreamingState } from '../chat/chatState.js';

export const UIElements = {
    tabs: document.querySelectorAll('.tab-button'),
    contents: document.querySelectorAll('.tab-content'),

    chatWindow: document.querySelector('.chat-window'),
    chatInput: document.getElementById('chat-input'),
    sendButton: document.getElementById('send-button'),

    configDropdown: document.getElementById('config-file-dropdown'),
    configView: document.getElementById('config-view'),
    configSaveButton: document.getElementById('config-save-button'),
};

export function refreshUIElements() {
    UIElements.chatWindow = document.querySelector('.chat-window');
    UIElements.chatInput = document.getElementById('chat-input');
    UIElements.sendButton = document.getElementById('send-button');
    UIElements.configDropdown = document.getElementById('config-file-dropdown');
    UIElements.configView = document.getElementById('config-view');
    UIElements.configSaveButton = document.getElementById('config-save-button');
    UIElements.recordButton = document.getElementById('record-button');
    UIElements.stopRecordButton = document.getElementById('stop-record-button');
}

export function escapeHTML(str) {
    if (!str) return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function markdownToHTML(text) {
    if (!text) return "";
    return window.electronAPI.markdownToHTML(text);
}

export function addCopyButtons(container) {
    if (!container) return;
    const preBlocks = container.querySelectorAll('pre');
    preBlocks.forEach(pre => {
        if (pre.querySelector('.copy-code-btn')) return;

        pre.style.position = 'relative';

        const btn = document.createElement('button');
        btn.className = 'copy-code-btn';
        btn.innerHTML = '📋';
        btn.title = 'Copy code';

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const codeElement = pre.querySelector('code');
            const code = codeElement ? codeElement.innerText : pre.innerText;
            
            const cleanCode = code.replace(/📋|✅/g, '').trim();

            navigator.clipboard.writeText(cleanCode).then(() => {
                btn.innerHTML = '✅';
                setTimeout(() => { btn.innerHTML = '📋'; }, 2000);
            }).catch(err => {
                console.error("Failed to copy text: ", err);
            });
        });

        pre.appendChild(btn);
    });
}

export function createMetaRow(index, timestamp, sender, textToEdit = "", textNode = null, targetWrapper = null) {
    if (index === null || index === undefined || sender === 'system') return null;

    const metaRow = document.createElement('div');
    metaRow.className = 'message-meta-row';
    metaRow.style.display = 'flex';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'time';
    timeSpan.textContent = timestamp ? new Date(timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
    metaRow.appendChild(timeSpan);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'message-actions';

    const btnRerun = document.createElement('button');
    btnRerun.className = 'turn-btn btn-rerun';
    btnRerun.title = 'Rerun';
    btnRerun.innerHTML = '🔄';
    btnRerun.onclick = (e) => {
        e.stopPropagation();
        const currentIdx = targetWrapper && targetWrapper.dataset.index !== undefined 
            ? parseInt(targetWrapper.dataset.index, 10) 
            : index;
        if (window.chatActions?.rerun) window.chatActions.rerun(isNaN(currentIdx) ? index : currentIdx);
    };

    const btnDelete = document.createElement('button');
    btnDelete.className = 'turn-btn btn-delete';
    btnDelete.title = 'Delete';
    btnDelete.innerHTML = '🗑️';
    btnDelete.onclick = (e) => {
        e.stopPropagation();
        const currentIdx = targetWrapper && targetWrapper.dataset.index !== undefined 
            ? parseInt(targetWrapper.dataset.index, 10) 
            : index;
        if (window.chatActions?.delete) window.chatActions.delete(isNaN(currentIdx) ? index : currentIdx);
    };

    const btnBranch = document.createElement('button');
    btnBranch.className = 'turn-btn btn-branch';
    btnBranch.title = 'Branch';
    btnBranch.innerHTML = '🌿';
    btnBranch.onclick = (e) => {
        e.stopPropagation();
        const currentIdx = targetWrapper && targetWrapper.dataset.index !== undefined 
            ? parseInt(targetWrapper.dataset.index, 10) 
            : index;
        if (window.chatActions?.branch) window.chatActions.branch(isNaN(currentIdx) ? index : currentIdx);
    };

    actionsDiv.appendChild(btnRerun);
    actionsDiv.appendChild(btnDelete);
    actionsDiv.appendChild(btnBranch);

    if (textToEdit && textNode && targetWrapper) {
        const btnEdit = document.createElement('button');
        btnEdit.className = 'turn-btn btn-edit';
        btnEdit.title = 'Edit';
        btnEdit.innerHTML = '✏️';
        btnEdit.onclick = (e) => {
            e.stopPropagation();
            const currentIdx = targetWrapper.dataset.index !== undefined 
                ? parseInt(targetWrapper.dataset.index, 10) 
                : index;
            enableEditMode(targetWrapper, isNaN(currentIdx) ? index : currentIdx, textToEdit, sender);
        };
        actionsDiv.appendChild(btnEdit);
    }

    metaRow.appendChild(actionsDiv);
    return metaRow;
}

export function enableEditMode(messageWrapper, index, originalText, sender) {
    const bubble = messageWrapper.querySelector('.chat-bubble') || messageWrapper;
    if (!bubble) return;
    const textNode = bubble.querySelector('.message-text') || bubble.querySelector('.swarm-text');

    if (bubble.querySelector('.edit-textarea')) return;

    // Khóa trạng thái nhập liệu chính để tránh xung đột thao tác khi chỉnh sửa
    setStreamingState(true);

    // Đảm bảo bong bóng chỉnh sửa luôn có chiều rộng tối thiểu hợp lý
    const editWidth = Math.max(300, bubble.offsetWidth);
    bubble.style.width = `${editWidth}px`;

    const textarea = document.createElement('textarea');
    textarea.className = 'edit-textarea';
    textarea.value = originalText;

    const editActionsContainer = document.createElement('div');
    editActionsContainer.className = 'edit-actions-container';

    const applyBtn = document.createElement('button');
    applyBtn.className = 'turn-btn';
    applyBtn.style.background = 'var(--accent-success)';
    applyBtn.style.color = 'white';
    applyBtn.style.border = 'none';
    applyBtn.innerHTML = '✓ Apply';
    applyBtn.onclick = async (e) => {
        e.stopPropagation();
        const newText = textarea.value.trim();
        const filename = window.currentActiveFilename;
        if (filename) {
            const res = await window.electronAPI.editTurn({ filename, index, newText });
            if (res.success) {
                if (textNode) {
                    if (sender === 'bot') {
                        textNode.innerHTML = markdownToHTML(newText);
                        addCopyButtons(textNode);
                    } else {
                        textNode.textContent = newText;
                    }
                    textNode.style.display = 'block';
                }
                bubble.style.width = '';
                textarea.remove();
                editActionsContainer.remove();
                // Giải phóng trạng thái khóa ô nhập chính
                setStreamingState(false);
            }
        }
    };

    const applyRerunBtn = document.createElement('button');
    applyRerunBtn.className = 'turn-btn';
    applyRerunBtn.style.background = 'var(--accent-primary)';
    applyRerunBtn.style.color = 'white';
    applyRerunBtn.style.border = 'none';
    applyRerunBtn.innerHTML = '⚡ Apply & Rerun';
    applyRerunBtn.onclick = async (e) => {
        e.stopPropagation();
        const newText = textarea.value.trim();
        const filename = window.currentActiveFilename;
        if (filename) {
            const res = await window.electronAPI.editTurn({ filename, index, newText });
            if (res.success) {
                if (textNode) {
                    if (sender === 'bot') {
                        textNode.innerHTML = markdownToHTML(newText);
                        addCopyButtons(textNode);
                    } else {
                        textNode.textContent = newText;
                    }
                    textNode.style.display = 'block';
                }
                bubble.style.width = '';
                textarea.remove();
                editActionsContainer.remove();

                if (window.chatActions && window.chatActions.rerun) {
                    // Rerun sẽ tự động quản lý khóa và khởi động lại luồng stream
                    window.chatActions.rerun(index);
                } else {
                    setStreamingState(false);
                }
            }
        }
    };

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'turn-btn';
    cancelBtn.innerHTML = '✗ Cancel';
    cancelBtn.onclick = (e) => {
        e.stopPropagation();
        bubble.style.width = '';
        textarea.remove();
        editActionsContainer.remove();
        if (textNode) textNode.style.display = 'block';
        // Giải phóng trạng thái khóa khi hủy bỏ
        setStreamingState(false);
    };

    editActionsContainer.appendChild(applyBtn);
    editActionsContainer.appendChild(applyRerunBtn);
    editActionsContainer.appendChild(cancelBtn);

    if (textNode) textNode.style.display = 'none';
    bubble.appendChild(textarea);
    bubble.appendChild(editActionsContainer);
    textarea.focus();
}

export function addDateSeparator(date) {
    const separator = document.createElement('div');
    separator.classList.add('chat-date-separator');
    separator.textContent = date;
    UIElements.chatWindow.appendChild(separator);
    return separator;
}