// File: renderer/uiMng.js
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

export function markdownToHTML(text) {
    if (!text) return "";
    
    let safe = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    safe = safe.replace(/```(?:[a-zA-Z0-9]+)?\n([\s\S]*?)\n```/g, '<pre class="markdown-code-block"><code>$1</code></pre>');
    safe = safe.replace(/`([^`\n]+)`/g, '<code class="markdown-inline-code">$1</code>');
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    safe = safe.replace(/^\s*[-*]\s+(.+)$/gm, '<ul><li>$1</li></ul>');
    safe = safe.replace(/<\/ul>\s*<ul>/g, '');
    safe = safe.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
    safe = safe.replace(/^##\s+(.+)$/gm, '<h2>$1</h2>');
    safe = safe.replace(/^#\s+(.+)$/gm, '<h1>$1</h1>');

    return safe;
}

// File: renderer/uiMng.js (Đoạn sửa đổi hàm addChatMessage và thêm helper)
export function addChatMessage(sender, message, timestamp, thoughts = "", index = null, attachments = []) {
    const wrapper = document.createElement('div');
    wrapper.classList.add('message', sender);

    if (index !== null) {
        wrapper.dataset.index = index;
    }

    let messageTypeClass = "";
    let cleanMessage = message;

    if (typeof message === "string") {
        if (message.startsWith("[ERROR]")) {
            messageTypeClass = "error";
            cleanMessage = message.replace("[ERROR]", "").trim();
        } else if (message.startsWith("[WARNING]")) {
            messageTypeClass = "warning";
            cleanMessage = message.replace("[WARNING]", "").trim();
        } else if (message.startsWith("[INFO]")) {
            messageTypeClass = "info";
            cleanMessage = message.replace("[INFO]", "").trim();
        }
    }

    if (messageTypeClass) {
        wrapper.classList.add(messageTypeClass);
    }

    if (thoughts && sender === 'bot') {
        const thoughtContainer = document.createElement('div');
        
        // Trạng thái mở rộng khi phản hồi chưa kết xuất xong ('...') và thu gọn khi đã hoàn tất
        const shouldCollapse = (message !== '...' && message !== '');
        thoughtContainer.className = `thought-container${shouldCollapse ? ' collapsed' : ''}`;
        
        const thoughtHeader = document.createElement('div');
        thoughtHeader.className = 'thought-header';
        thoughtHeader.textContent = '🧠 Thinking Process';
        
        const thoughtContent = document.createElement('div');
        thoughtContent.className = 'thought-content';
        
        // Định dạng Markdown cấu trúc suy nghĩ
        thoughtContent.innerHTML = markdownToHTML(thoughts);
        
        thoughtContainer.appendChild(thoughtHeader);
        thoughtContainer.appendChild(thoughtContent);

        thoughtContainer.addEventListener('click', (e) => {
            e.stopPropagation();
            thoughtContainer.classList.toggle('collapsed');
        });

        wrapper.appendChild(thoughtContainer);
    }

    const bubble = document.createElement('div');
    bubble.classList.add('chat-bubble', sender);

    const textNode = document.createElement('div');
    textNode.className = 'message-text';
    
    if (sender === 'bot') {
        textNode.innerHTML = markdownToHTML(cleanMessage);
    } else {
        textNode.textContent = cleanMessage;
    }
    
    bubble.appendChild(textNode);
    wrapper.appendChild(bubble);

    const attachmentsList = Array.isArray(attachments) ? attachments : (attachments ? [attachments] : []);
    if (attachmentsList.length > 0) {
        const attContainer = document.createElement('div');
        attContainer.className = 'chat-bubble-attachments';

        attachmentsList.forEach(att => {
            if (att.type === 'image' && att.data) {
                const imgWrapper = document.createElement('div');
                imgWrapper.className = 'bubble-attachment-image';
                const img = document.createElement('img');
                img.src = `data:${att.mimeType || 'image/jpeg'};base64,${att.data}`;
                img.onclick = () => {
                    const win = window.open();
                    win.document.write(`<img src="${img.src}" style="max-width:100%; max-height:100%; display:block; margin:auto;" />`);
                };
                imgWrapper.appendChild(img);
                attContainer.appendChild(imgWrapper);
            } else if (att.type === 'text') {
                const textWrapper = document.createElement('div');
                textWrapper.className = 'bubble-attachment-text collapsed';
                
                const textHeader = document.createElement('div');
                textHeader.className = 'attachment-text-header';
                textHeader.innerHTML = `📄 <strong>${att.name || 'Attached Code File'}</strong> <span class="toggle-indicator">▼</span>`;
                
                const textBody = document.createElement('pre');
                textBody.className = 'attachment-text-body';
                textBody.textContent = att.data || att.text || '';

                textWrapper.appendChild(textHeader);
                textWrapper.appendChild(textBody);

                textHeader.onclick = (e) => {
                    e.stopPropagation();
                    textWrapper.classList.toggle('collapsed');
                    const indicator = textHeader.querySelector('.toggle-indicator');
                    if (textWrapper.classList.contains('collapsed')) {
                        indicator.textContent = '▼';
                    } else {
                        indicator.textContent = '▲';
                    }
                };

                attContainer.appendChild(textWrapper);
            }
        });

        wrapper.appendChild(attContainer);
    }

    const metaRow = document.createElement('div');
    metaRow.className = 'message-meta-row';

    if (sender !== 'system' && index !== null) {
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'message-actions';

        const rerunBtn = document.createElement('button');
        rerunBtn.className = 'turn-btn';
        rerunBtn.innerHTML = '🔄 Rerun';
        rerunBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.chatActions && window.chatActions.rerun) {
                window.chatActions.rerun(index);
            }
        });

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'turn-btn';
        deleteBtn.innerHTML = '🗑️ Delete';
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.chatActions && window.chatActions.delete) {
                window.chatActions.delete(index);
            }
        });

        const branchBtn = document.createElement('button');
        branchBtn.className = 'turn-btn';
        branchBtn.innerHTML = '🌿 Branch';
        branchBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.chatActions && window.chatActions.branch) {
                window.chatActions.branch(index);
            }
        });

        // NÚT CHỨC NĂNG EDIT MỚI
        const editBtn = document.createElement('button');
        editBtn.className = 'turn-btn';
        editBtn.innerHTML = '✏️ Edit';
        editBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            enableEditMode(wrapper, index, cleanMessage, sender);
        });

        actionsDiv.appendChild(rerunBtn);
        actionsDiv.appendChild(deleteBtn);
        actionsDiv.appendChild(branchBtn);
        actionsDiv.appendChild(editBtn);
        metaRow.appendChild(actionsDiv);
    }

    if (timestamp) {
        const time = document.createElement('span');
        time.classList.add('time');
        time.style.fontSize = '10px';
        time.style.color = 'var(--text-muted)';
        time.textContent = new Date(timestamp).toLocaleTimeString();
        metaRow.appendChild(time);
    }

    if (metaRow.hasChildNodes()) {
        wrapper.appendChild(metaRow);
    }

    UIElements.chatWindow.appendChild(wrapper);
    return wrapper;
}

// Hàm bổ trợ chuyển đổi bubble sang chế độ textarea chỉnh sửa trực tiếp kèm 3 nút điều khiển
function enableEditMode(messageWrapper, index, originalText, sender) {
    const bubble = messageWrapper.querySelector('.chat-bubble');
    const textNode = bubble.querySelector('.message-text');

    // Chặn trùng lặp nếu đang mở sửa đổi sẵn
    if (bubble.querySelector('.edit-textarea')) return;

    // NÂNG CẤP CHIỀU RỘNG: Đo chiều rộng thực tế hiện tại của bubble và gán cứng tạm thời
    // để tránh bong bóng bị co rúm lại khi ẩn đi node message-text cũ
    const currentWidth = bubble.offsetWidth;
    bubble.style.width = `${currentWidth}px`;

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
                if (sender === 'bot') {
                    textNode.innerHTML = markdownToHTML(newText);
                } else {
                    textNode.textContent = newText;
                }
                bubble.style.width = ''; // Giải phóng chiều rộng tạm thời về chế độ tự động
                textarea.remove();
                editActionsContainer.remove();
                textNode.style.display = 'block';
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
                bubble.style.width = ''; // Giải phóng chiều rộng tạm thời về chế độ tự động
                if (window.chatActions && window.chatActions.rerun) {
                    window.chatActions.rerun(index);
                }
            }
        }
    };

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'turn-btn';
    cancelBtn.innerHTML = '✗ Cancel';
    cancelBtn.onclick = (e) => {
        e.stopPropagation();
        bubble.style.width = ''; // Giải phóng chiều rộng tạm thời về chế độ tự động
        textarea.remove();
        editActionsContainer.remove();
        textNode.style.display = 'block';
    };

    editActionsContainer.appendChild(applyBtn);
    editActionsContainer.appendChild(applyRerunBtn);
    editActionsContainer.appendChild(cancelBtn);

    textNode.style.display = 'none';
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