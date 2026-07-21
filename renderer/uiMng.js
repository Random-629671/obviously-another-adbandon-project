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

export function addChatMessage(sender, message, timestamp, thoughts = "", index = null, attachments = [], callId = null, toolCalls = null, toolResult = null, metadata = null) {
    // 1. Xử lý hiển thị kết quả MCP (MCP Result)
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
            const tmplPreview = document.getElementById('tmpl-mcp-result-preview');
            const clonePreview = tmplPreview.content.cloneNode(true);
            const resultBox = clonePreview.querySelector('.mcp-result-preview');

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

            const truncatedStr = isTruncated ? window.getString('mcpPreviewTruncated') : '';
            resultBox.querySelector('.mcp-preview-header').textContent = window.getString('mcpPreviewHeader', truncatedStr);
            resultBox.querySelector('.mcp-preview-body').innerHTML = markdownToHTML(displayContent);

            addCopyButtons(resultBox);
            matchingCall.appendChild(resultBox);
            UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
            return matchingCall.parentElement;
        }

        const tmplMcp = document.getElementById('tmpl-mcp-container');
        const cloneMcp = tmplMcp.content.cloneNode(true);
        const mcpContainer = cloneMcp.querySelector('.mcp-container');
        mcpContainer.classList.add('result');

        if (resultId) {
            mcpContainer.setAttribute('data-call-id', resultId);
        }

        mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolResult');
        const mcpContent = mcpContainer.querySelector('.mcp-content');
        mcpContent.innerHTML = markdownToHTML(toolResult ? toolResult.text : message);
        addCopyButtons(mcpContent);

        const wrapper = document.createElement('div');
        wrapper.classList.add('message', sender);
        wrapper.appendChild(mcpContainer);
        UIElements.chatWindow.appendChild(wrapper);
        return wrapper;
    }

    // 2. Xử lý yêu cầu gọi công cụ MCP (MCP Call)
    const isMcpCall = (toolCalls && toolCalls.length > 0) || (typeof message === 'string' && (message.startsWith('🛠️') || message.includes('Calling MCP Tool')) && sender === 'bot');
    if (sender === 'bot' && isMcpCall) {
        const wrapper = document.createElement('div');
        wrapper.classList.add('message', sender);
        const tmplMcp = document.getElementById('tmpl-mcp-container');

        if (toolCalls && toolCalls.length > 0) {
            toolCalls.forEach(tc => {
                const cloneMcp = tmplMcp.content.cloneNode(true);
                const mcpContainer = cloneMcp.querySelector('.mcp-container');
                mcpContainer.classList.add('calling');
                mcpContainer.setAttribute('data-call-id', tc.id);

                mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolCall');
                const formattedMsg = window.getString('mcpCalling', tc.name, JSON.stringify(tc.args, null, 2));
                const mcpContent = mcpContainer.querySelector('.mcp-content');
                mcpContent.innerHTML = markdownToHTML(formattedMsg);
                addCopyButtons(mcpContent);

                wrapper.appendChild(mcpContainer);
            });
        } else {
            const cloneMcp = tmplMcp.content.cloneNode(true);
            const mcpContainer = cloneMcp.querySelector('.mcp-container');
            mcpContainer.classList.add('calling');
            if (callId) {
                mcpContainer.setAttribute('data-call-id', callId);
            }

            mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolCall');
            const mcpContent = mcpContainer.querySelector('.mcp-content');
            mcpContent.innerHTML = markdownToHTML(message);
            addCopyButtons(mcpContent);

            wrapper.appendChild(mcpContainer);
        }

        UIElements.chatWindow.appendChild(wrapper);
        return wrapper;
    }

    // 3. Xử lý lượt hội thoại thông thường (User / Bot / System)
    const tmplMsg = document.getElementById('tmpl-chat-message');
    const cloneMsg = tmplMsg.content.cloneNode(true);
    const wrapper = cloneMsg.querySelector('.message');
    wrapper.classList.add(sender);

    if (index !== null) {
        wrapper.dataset.index = index;
    }

    // [CẬP NHẬT] Phát hiện metadata Swarm nội bộ để render Badge cực chất
    if (metadata && metadata.isSwarmInternal) {
        wrapper.classList.add('swarm-internal');
        const agentBadge = wrapper.querySelector('.swarm-agent-badge');
        agentBadge.style.display = 'inline-block';
        agentBadge.textContent = `🤖 Swarm Agent: ${metadata.agentName || "Agent"}`;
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

    // Render quy trình suy nghĩ (Thinking process)
    if (thoughts && sender === 'bot') {
        const thoughtContainer = wrapper.querySelector('.thought-container');
        thoughtContainer.style.display = 'block';
        const shouldCollapse = (message !== '...' && message !== '');
        if (shouldCollapse) {
            thoughtContainer.classList.add('collapsed');
        }
        
        thoughtContainer.querySelector('.thought-header').textContent = window.getString('thinkingProcess');
        const thoughtContent = thoughtContainer.querySelector('.thought-content');
        thoughtContent.innerHTML = markdownToHTML(thoughts);
        addCopyButtons(thoughtContent);

        thoughtContainer.addEventListener('click', (e) => {
            e.stopPropagation();
            thoughtContainer.classList.toggle('collapsed');
        });
    }

    // Render nội dung văn bản chính
    const textNode = wrapper.querySelector('.message-text');
    if (sender === 'bot') {
        textNode.innerHTML = markdownToHTML(cleanMessage);
        addCopyButtons(textNode);
    } else {
        textNode.textContent = cleanMessage;
    }

    // Render các tệp đính kèm (Attachments)
    const attachmentsList = Array.isArray(attachments) ? attachments : (attachments ? [attachments] : []);
    if (attachmentsList.length > 0) {
        const attContainer = wrapper.querySelector('.chat-bubble-attachments');
        attContainer.style.display = 'block';

        attachmentsList.forEach(att => {
            if (att.type === 'image') {
                const tmplAtt = document.getElementById('tmpl-attachment-image');
                const cloneAtt = tmplAtt.content.cloneNode(true);
                const img = cloneAtt.querySelector('img');
                
                img.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'image/jpeg'};base64,${att.data}` : '');
                img.onload = () => {
                    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
                };
                img.onclick = () => {
                    const win = window.open();
                    win.document.write(`<img src="${img.src}" style="max-width:100%; max-height:100%; display:block; margin:auto;" />`);
                };

                attContainer.appendChild(cloneAtt);
            } else if (att.type === 'video') {
                const tmplAtt = document.getElementById('tmpl-attachment-video');
                const cloneAtt = tmplAtt.content.cloneNode(true);
                const video = cloneAtt.querySelector('video');
                
                video.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'video/mp4'};base64,${att.data}` : '');
                video.onloadeddata = () => {
                    if (video.src.startsWith('blob:')) URL.revokeObjectURL(video.src);
                };

                attContainer.appendChild(cloneAtt);
            } else if (att.type === 'text') {
                const tmplAtt = document.getElementById('tmpl-attachment-text');
                const cloneAtt = tmplAtt.content.cloneNode(true);
                const textWrapper = cloneAtt.querySelector('.bubble-attachment-text');
                const textHeader = cloneAtt.querySelector('.attachment-text-header');
                const textBody = cloneAtt.querySelector('.attachment-text-body');

                const nameLabel = escapeHTML(att.name || window.getString('attachedCodeFileDefault'));
                textHeader.innerHTML = `${window.getString('attachedCodeFile', nameLabel)} <span class="toggle-indicator">▼</span>`;
                textBody.textContent = att.data || att.text || '';
                addCopyButtons(textWrapper);

                textHeader.onclick = (e) => {
                    e.stopPropagation();
                    textWrapper.classList.toggle('collapsed');
                    const indicator = textHeader.querySelector('.toggle-indicator');
                    indicator.textContent = textWrapper.classList.contains('collapsed') ? '▼' : '▲';
                };

                attContainer.appendChild(cloneAtt);
            }
        });
    }

    // Render các nút tương tác và thông tin thời gian (Meta actions & Timestamp)
    const metaRow = wrapper.querySelector('.message-meta-row');
    const actionsDiv = wrapper.querySelector('.message-actions');

    if (sender !== 'system' && index !== null) {
        metaRow.style.display = 'flex';

        metaRow.querySelector('.btn-rerun').onclick = (e) => {
            e.stopPropagation();
            if (window.chatActions?.rerun) window.chatActions.rerun(index);
        };
        metaRow.querySelector('.btn-delete').onclick = (e) => {
            e.stopPropagation();
            if (window.chatActions?.delete) window.chatActions.delete(index);
        };
        metaRow.querySelector('.btn-branch').onclick = (e) => {
            e.stopPropagation();
            if (window.chatActions?.branch) window.chatActions.branch(index);
        };
        metaRow.querySelector('.btn-edit').onclick = (e) => {
            e.stopPropagation();
            enableEditMode(wrapper, index, cleanMessage, sender);
        };
    } else {
        actionsDiv.remove();
    }

    if (timestamp) {
        metaRow.style.display = 'flex';
        const timeSpan = metaRow.querySelector('.time');
        timeSpan.textContent = new Date(timestamp).toLocaleTimeString();
    } else {
        metaRow.querySelector('.time').remove();
    }

    // Nếu không có cả actions lẫn timestamp thì dọn dẹp metaRow
    if (sender === 'system' && !timestamp) {
        metaRow.remove();
    }

    UIElements.chatWindow.appendChild(cloneMsg);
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
