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

export function addChatMessage(sender, message, timestamp, thoughts = "", index = null, attachments = [], callId = null, toolCalls = null, toolResult = null) {
    const wrapper = document.createElement('div');
    wrapper.classList.add('message', sender);

    if (index !== null) {
        wrapper.dataset.index = index;
    }

    const isMcpResult = (toolResult) || (typeof message === 'string' && (message.startsWith('📥') || message.includes('MCP Result for')) && sender === 'bot');
    if (sender === 'bot' && isMcpResult) {
        const resultId = toolResult ? toolResult.id : callId;
        let matchingCall = null;
        if (resultId) {
            matchingCall = UIElements.chatWindow.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`);
        } else {
            matchingCall = UIElements.chatWindow.querySelector('.mcp-container.calling:last-of-type');
        }

        if (matchingCall) {
            const resultBox = document.createElement('div');
            resultBox.className = 'mcp-result-preview';
            if (resultId) {
                resultBox.setAttribute('data-call-id', resultId);
            }

            let previewText = toolResult ? toolResult.text : message;
            if (typeof previewText === 'string') {
                previewText = previewText.replace(/📥 \*\*MCP Result for\*\*.*?\n/s, "").trim();
            }

            const maxLength = 300;
            let isTruncated = false;
            let displayContent = previewText;
            if (previewText && previewText.length > maxLength) {
                displayContent = previewText.substring(0, maxLength);
                isTruncated = true;
            }

            const truncatedStr = isTruncated ? window.getString('mcp_preview_truncated') : '';
            resultBox.innerHTML = `
                <div class="mcp-preview-header">${window.getString('mcp_preview_header', truncatedStr)}</div>
                <div class="mcp-preview-body">${markdownToHTML(displayContent)}</div>
            `;
            addCopyButtons(resultBox);
            matchingCall.appendChild(resultBox);
            UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
            return matchingCall.parentElement;
        }

        const mcpContainer = document.createElement('div');
        mcpContainer.className = `mcp-container result`;
        if (resultId) {
            mcpContainer.setAttribute('data-call-id', resultId);
        }
        const mcpHeader = document.createElement('div');
        mcpHeader.className = 'mcp-header';
        mcpHeader.textContent = window.getString('mcp_tool_result');
        const mcpContent = document.createElement('div');
        mcpContent.className = 'mcp-content';
        mcpContent.innerHTML = markdownToHTML(toolResult ? toolResult.text : message);
        addCopyButtons(mcpContent);
        mcpContainer.appendChild(mcpHeader);
        mcpContainer.appendChild(mcpContent);
        wrapper.appendChild(mcpContainer);
        UIElements.chatWindow.appendChild(wrapper);
        return wrapper;
    }

    const isMcpCall = (toolCalls && toolCalls.length > 0) || (typeof message === 'string' && (message.startsWith('🛠️') || message.includes('Calling MCP Tool')) && sender === 'bot');
    if (sender === 'bot' && isMcpCall) {
        if (toolCalls && toolCalls.length > 0) {
            toolCalls.forEach(tc => {
                const mcpContainer = document.createElement('div');
                mcpContainer.className = `mcp-container calling`;
                mcpContainer.setAttribute('data-call-id', tc.id);

                const mcpHeader = document.createElement('div');
                mcpHeader.className = 'mcp-header';
                mcpHeader.textContent = window.getString('mcp_tool_call');

                const formattedMsg = window.getString('mcp_calling', tc.name, JSON.stringify(tc.args, null, 2));
                const mcpContent = document.createElement('div');
                mcpContent.className = 'mcp-content';
                mcpContent.innerHTML = markdownToHTML(formattedMsg);
                addCopyButtons(mcpContent);

                mcpContainer.appendChild(mcpHeader);
                mcpContainer.appendChild(mcpContent);
                wrapper.appendChild(mcpContainer);
            });
        } else {
            const mcpContainer = document.createElement('div');
            mcpContainer.className = `mcp-container calling`;
            if (callId) {
                mcpContainer.setAttribute('data-call-id', callId);
            }

            const mcpHeader = document.createElement('div');
            mcpHeader.className = 'mcp-header';
            mcpHeader.textContent = window.getString('mcp_tool_call');

            const mcpContent = document.createElement('div');
            mcpContent.className = 'mcp-content';
            mcpContent.innerHTML = markdownToHTML(message);
            addCopyButtons(mcpContent);

            mcpContainer.appendChild(mcpHeader);
            mcpContainer.appendChild(mcpContent);
            wrapper.appendChild(mcpContainer);
        }

        UIElements.chatWindow.appendChild(wrapper);
        return wrapper;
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
        const shouldCollapse = (message !== '...' && message !== '');
        thoughtContainer.className = `thought-container${shouldCollapse ? ' collapsed' : ''}`;
        
        const thoughtHeader = document.createElement('div');
        thoughtHeader.className = 'thought-header';
        thoughtHeader.textContent = window.getString('thinking_process');
        
        const thoughtContent = document.createElement('div');
        thoughtContent.className = 'thought-content';
        
        thoughtContent.innerHTML = markdownToHTML(thoughts);
        addCopyButtons(thoughtContent);
        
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
        addCopyButtons(textNode);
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
            if (att.type === 'image') {
                const imgWrapper = document.createElement('div');
                imgWrapper.className = 'bubble-attachment-image';
                const img = document.createElement('img');
                img.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'image/jpeg'};base64,${att.data}` : '');
                
                // Giải phóng bộ đệm Object URL tạm thời khi kết xuất ảnh hoàn tất để dọn dẹp RAM
                img.onload = () => {
                    if (img.src.startsWith('blob:')) {
                        URL.revokeObjectURL(img.src);
                    }
                };

                img.onclick = () => {
                    const win = window.open();
                    win.document.write(`<img src="${img.src}" style="max-width:100%; max-height:100%; display:block; margin:auto;" />`);
                };
                imgWrapper.appendChild(img);
                attContainer.appendChild(imgWrapper);
            } else if (att.type === 'video') {
                const vidWrapper = document.createElement('div');
                vidWrapper.className = 'bubble-attachment-video';
                const video = document.createElement('video');
                video.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'video/mp4'};base64,${att.data}` : '');
                video.controls = true;
                video.playsInline = true;

                // Giải phóng bộ đệm Object URL tạm thời khi nạp frame dữ liệu video đầu tiên
                video.onloadeddata = () => {
                    if (video.src.startsWith('blob:')) {
                        URL.revokeObjectURL(video.src);
                    }
                };

                vidWrapper.appendChild(video);
                attContainer.appendChild(vidWrapper);
            } else if (att.type === 'text') {
                const textWrapper = document.createElement('div');
                textWrapper.className = 'bubble-attachment-text collapsed';
                
                const textHeader = document.createElement('div');
                textHeader.className = 'attachment-text-header';
                
                // Lọc sạch tên tệp đính kèm để triệt tiêu lỗ hổng Stored XSS
                const nameLabel = escapeHTML(att.name || window.getString('attached_code_file_default'));
                textHeader.innerHTML = `${window.getString('attached_code_file', nameLabel)} <span class="toggle-indicator">▼</span>`;
                
                const textBody = document.createElement('pre');
                textBody.className = 'attachment-text-body';
                textBody.textContent = att.data || att.text || '';

                textWrapper.appendChild(textHeader);
                textWrapper.appendChild(textBody);
                addCopyButtons(textWrapper);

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

function enableEditMode(messageWrapper, index, originalText, sender) {
    const bubble = messageWrapper.querySelector('.chat-bubble');
    const textNode = bubble.querySelector('.message-text');

    if (bubble.querySelector('.edit-textarea')) return;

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
                    addCopyButtons(textNode);
                } else {
                    textNode.textContent = newText;
                }
                bubble.style.width = '';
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
                bubble.style.width = '';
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
        bubble.style.width = '';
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