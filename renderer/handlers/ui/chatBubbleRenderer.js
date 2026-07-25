import { UIElements, escapeHTML, markdownToHTML, addCopyButtons, createMetaRow, enableEditMode } from './domHelpers.js';
import { createSwarmBox } from './swarmBoxRenderer.js';

export function addChatMessage(sender, message, timestamp, thoughts = "", index = null, attachments = [], callId = null, toolCalls = null, toolResult = null, metadata = null) {
    const hasToolCalls = (toolCalls && toolCalls.length > 0);
    const isMcpCallText = typeof message === 'string' && (message.startsWith('🛠️') || message.includes('Calling MCP Tool'));
    const isMcpCall = hasToolCalls || (isMcpCallText && sender === 'bot');
    const isMcpResultOnly = !isMcpCall && ((toolResult) || (typeof message === 'string' && (message.startsWith('📥') || message.includes('MCP Result for')) && sender === 'bot'));
    const isSwarm = !!(metadata && metadata.isSwarmInternal);

    if (isSwarm) {
        const agentName = metadata.agentName || "Agent";
        const agentKey = metadata.agentKey || `history_${index}_${agentName}`;
        
        // Không gọi createSwarmBox cho lượt tool result thuần túy để tránh nhân bản text kết quả vào body
        if (!isMcpResultOnly) {
            let textToDisplay = message || "";
            let agentThoughts = metadata.thoughts || thoughts || "";
            if (!agentThoughts && typeof textToDisplay === 'string' && textToDisplay.includes('<think>')) {
                const thinkRegex = /<think>([\s\S]*?)<\/think>/gi;
                textToDisplay = textToDisplay.replace(thinkRegex, (match, p1) => {
                    agentThoughts += p1.trim() + "\n";
                    return "";
                }).trim();
            }

            if (isMcpCallText && !hasToolCalls) {
                textToDisplay = "";
            }

            if (textToDisplay || agentThoughts) {
                createSwarmBox(agentName, agentKey, 'completed', textToDisplay, agentThoughts, index, timestamp);
            }
        }

        if (!isMcpCall && !isMcpResultOnly) {
            return null;
        }
    }

    const targetAgentKey = metadata ? metadata.agentKey : null;
    const targetSwarmContainer = targetAgentKey ? UIElements.chatWindow.querySelector(`.swarm-container[data-agent-key="${targetAgentKey}"] .swarm-body`) : null;

    if (sender === 'bot' && isMcpResultOnly) {
        const resultId = toolResult ? toolResult.id : callId;
        let matchingCall = null;
        if (targetSwarmContainer) {
            matchingCall = targetSwarmContainer.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`) || targetSwarmContainer.querySelector('.mcp-container.calling:last-of-type');
        } else if (resultId) {
            matchingCall = UIElements.chatWindow.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`);
        } else {
            matchingCall = UIElements.chatWindow.querySelector('.mcp-container.calling:last-of-type');
        }

        let previewText = toolResult ? (toolResult.text || JSON.stringify(toolResult, null, 2)) : message;
        if (typeof previewText === 'string') {
            previewText = previewText.replace(/📥 \*\*MCP Result for\*\*.*?\n/s, "").trim();
        }

        if (matchingCall) {
            const tmplPreview = document.getElementById('tmpl-mcp-result-preview');
            const clonePreview = tmplPreview.content.cloneNode(true);
            const resultBox = clonePreview.querySelector('.mcp-result-preview');

            if (resultId) resultBox.setAttribute('data-call-id', resultId);

            const headerTitle = window.getString('mcpToolResult') || 'TOOL RESULT';
            resultBox.querySelector('.mcp-preview-header').textContent = headerTitle;
            resultBox.querySelector('.mcp-preview-body').innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(previewText)}</code></pre>`;

            addCopyButtons(resultBox);
            matchingCall.appendChild(resultBox);
            
            if (UIElements.chatWindow) {
                const isNearBottom = UIElements.chatWindow.scrollHeight - UIElements.chatWindow.scrollTop - UIElements.chatWindow.clientHeight < 150;
                if (isNearBottom) UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
            }
            return matchingCall.parentElement;
        }

        const tmplMcp = document.getElementById('tmpl-mcp-container');
        const cloneMcp = tmplMcp.content.cloneNode(true);
        const mcpContainer = cloneMcp.querySelector('.mcp-container');
        mcpContainer.classList.add('result');

        if (resultId) mcpContainer.setAttribute('data-call-id', resultId);

        mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolResult') || 'TOOL RESULT';
        const mcpContent = mcpContainer.querySelector('.mcp-content');
        mcpContent.innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(previewText)}</code></pre>`;
        addCopyButtons(mcpContent);

        if (targetSwarmContainer) {
            targetSwarmContainer.appendChild(mcpContainer);
            return mcpContainer;
        }

        const wrapper = document.createElement('div');
        wrapper.classList.add('message', sender);
        if (index !== null) wrapper.dataset.index = index;
        wrapper.appendChild(mcpContainer);

        if (index !== null) {
            const metaRow = createMetaRow(index, timestamp, sender, "", null, wrapper);
            if (metaRow) wrapper.appendChild(metaRow);
        }

        UIElements.chatWindow.appendChild(wrapper);
        return wrapper;
    }

    let turnIndex = index;
    if (turnIndex === null && sender !== 'system') {
        const existingIndexNodes = UIElements.chatWindow.querySelectorAll('.message[data-index], .swarm-container[data-index]');
        if (existingIndexNodes.length > 0) {
            const lastNode = existingIndexNodes[existingIndexNodes.length - 1];
            const lastIndex = parseInt(lastNode.dataset.index, 10);
            turnIndex = !isNaN(lastIndex) ? lastIndex + 1 : 0;
        } else {
            turnIndex = 0;
        }
    }

    let cleanMessage = message || "";
    let messageTypeClass = "";

    if (typeof cleanMessage === "string") {
        if (cleanMessage.startsWith("[ERROR]")) {
            messageTypeClass = "error";
            cleanMessage = cleanMessage.replace("[ERROR]", "").trim();
        } else if (cleanMessage.startsWith("[WARNING]")) {
            messageTypeClass = "warning";
            cleanMessage = cleanMessage.replace("[WARNING]", "").trim();
        } else if (cleanMessage.startsWith("[INFO]")) {
            messageTypeClass = "info";
            cleanMessage = cleanMessage.replace("[INFO]", "").trim();
        }
    }

    let wrapper = null;
    const hasTextContent = typeof cleanMessage === 'string' && cleanMessage.trim().length > 0 && cleanMessage.trim() !== '...' && cleanMessage.trim() !== '[Calling tool...]';
    const hasThoughts = thoughts && thoughts.trim().length > 0;
    // Chỉ coi là pure tool call khi KHÔNG CÓ text content lẫn thoughts
    const isOnlyMcpContent = isMcpCall && !hasTextContent && !hasThoughts;

    if (!isSwarm && !isOnlyMcpContent && (sender !== 'bot' || !isMcpCall || hasTextContent || hasThoughts)) {
        const tmplMsg = document.getElementById('tmpl-chat-message');
        const cloneMsg = tmplMsg.content.cloneNode(true);
        wrapper = cloneMsg.querySelector('.message');
        wrapper.classList.add(sender);

        if (turnIndex !== null) wrapper.dataset.index = turnIndex;
        if (messageTypeClass) wrapper.classList.add(messageTypeClass);

        const thoughtContainer = wrapper.querySelector('.thought-container');
        if (thoughtContainer) {
            const headerEl = thoughtContainer.querySelector('.thought-header');
            if (headerEl) {
                headerEl.textContent = window.getString('thinkingProcess') || 'THINKING PROCESS';
            }

            thoughtContainer.addEventListener('click', (e) => {
                e.stopPropagation();
                thoughtContainer.classList.toggle('collapsed');
            });

            if (hasThoughts && sender === 'bot') {
                thoughtContainer.style.display = 'block';
                if (hasTextContent) {
                    thoughtContainer.classList.add('collapsed');
                }
                const thoughtContent = thoughtContainer.querySelector('.thought-content');
                if (thoughtContent) {
                    thoughtContent.innerHTML = markdownToHTML(thoughts);
                    addCopyButtons(thoughtContent);
                }
            } else {
                thoughtContainer.style.display = 'none';
            }
        }

        const textNode = wrapper.querySelector('.message-text');
        if (textNode) {
            if (sender === 'bot') {
                textNode.innerHTML = markdownToHTML(cleanMessage);
                addCopyButtons(textNode);
            } else {
                textNode.textContent = cleanMessage;
            }
        }

        const attachmentsList = Array.isArray(attachments) ? attachments : (attachments ? [attachments] : []);
        if (attachmentsList.length > 0) {
            const attContainer = wrapper.querySelector('.chat-bubble-attachments');
            if (attContainer) {
                attContainer.style.display = 'block';

                attachmentsList.forEach(att => {
                    if (att.type === 'image') {
                        const tmplAtt = document.getElementById('tmpl-attachment-image');
                        const cloneAtt = tmplAtt.content.cloneNode(true);
                        const img = cloneAtt.querySelector('img');
                        
                        img.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'image/jpeg'};base64,${att.data}` : '');
                        img.onload = () => { if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src); };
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
                        video.onloadeddata = () => { if (video.src.startsWith('blob:')) URL.revokeObjectURL(video.src); };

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
                            if (indicator) indicator.textContent = textWrapper.classList.contains('collapsed') ? '▼' : '▲';
                        };

                        attContainer.appendChild(cloneAtt);
                    }
                });
            }
        }

        const bubble = wrapper.querySelector('.chat-bubble');
        const metaRow = wrapper.querySelector('.message-meta-row');
        
        if (bubble && metaRow) {
            const bubbleWrapper = document.createElement('div');
            bubbleWrapper.className = 'message-bubble-wrapper';
            bubble.parentNode.insertBefore(bubbleWrapper, bubble);
            bubbleWrapper.appendChild(bubble);
            bubbleWrapper.appendChild(metaRow);
        }

        if (sender !== 'system' && turnIndex !== null && metaRow) {
            metaRow.style.display = 'flex';

            const btnRerun = metaRow.querySelector('.btn-rerun');
            if (btnRerun) btnRerun.onclick = (e) => {
                e.stopPropagation();
                const currentIdx = parseInt(wrapper.dataset.index, 10);
                if (window.chatActions?.rerun) window.chatActions.rerun(isNaN(currentIdx) ? turnIndex : currentIdx);
            };
            const btnDelete = metaRow.querySelector('.btn-delete');
            if (btnDelete) btnDelete.onclick = (e) => {
                e.stopPropagation();
                const currentIdx = parseInt(wrapper.dataset.index, 10);
                if (window.chatActions?.delete) window.chatActions.delete(isNaN(currentIdx) ? turnIndex : currentIdx);
            };
            const btnBranch = metaRow.querySelector('.btn-branch');
            if (btnBranch) btnBranch.onclick = (e) => {
                e.stopPropagation();
                const currentIdx = parseInt(wrapper.dataset.index, 10);
                if (window.chatActions?.branch) window.chatActions.branch(isNaN(currentIdx) ? turnIndex : currentIdx);
            };
            const btnEdit = metaRow.querySelector('.btn-edit');
            if (btnEdit) btnEdit.onclick = (e) => {
                e.stopPropagation();
                const currentIdx = parseInt(wrapper.dataset.index, 10);
                const textToEdit = textNode ? textNode.textContent : cleanMessage;
                enableEditMode(wrapper, isNaN(currentIdx) ? turnIndex : currentIdx, textToEdit, sender);
            };
        }

        const timeSpan = metaRow ? metaRow.querySelector('.time') : null;
        if (timeSpan) {
            const timeVal = timestamp ? new Date(timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
            timeSpan.textContent = timeVal;
        }

        if (sender === 'system' && !timestamp) {
            metaRow?.remove();
        }

        UIElements.chatWindow.appendChild(cloneMsg);
    }

    if (sender === 'bot' && isMcpCall) {
        const tmplMcp = document.getElementById('tmpl-mcp-container');
        const parentNode = targetSwarmContainer || wrapper || document.createElement('div');
        if (!wrapper && !targetSwarmContainer) {
            parentNode.classList.add('message', sender);
            if (turnIndex !== null) parentNode.dataset.index = turnIndex;
        }

        if (hasToolCalls) {
            toolCalls.forEach(tc => {
                const cloneMcp = tmplMcp.content.cloneNode(true);
                const mcpContainer = cloneMcp.querySelector('.mcp-container');
                mcpContainer.classList.add('calling');
                mcpContainer.setAttribute('data-call-id', tc.id);

                mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolCall') || 'TOOL CALL';
                const formattedArgs = typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args, null, 2);
                const formattedMsg = `🛠️ ${tc.name}\n${formattedArgs}`;
                const mcpContent = mcpContainer.querySelector('.mcp-content');
                mcpContent.innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(formattedMsg)}</code></pre>`;
                addCopyButtons(mcpContent);

                if (toolResult && (toolResult.id === tc.id || !toolResult.id)) {
                    let previewText = toolResult.text || toolResult.content || JSON.stringify(toolResult, null, 2);
                    if (typeof previewText === 'string') {
                        previewText = previewText.replace(/📥 \*\*MCP Result for\*\*.*?\n/s, "").trim();
                    }
                    const tmplPreview = document.getElementById('tmpl-mcp-result-preview');
                    const clonePreview = tmplPreview.content.cloneNode(true);
                    const resultBox = clonePreview.querySelector('.mcp-result-preview');
                    if (toolResult.id) resultBox.setAttribute('data-call-id', toolResult.id);

                    resultBox.querySelector('.mcp-preview-header').textContent = window.getString('mcpToolResult') || 'TOOL RESULT';
                    resultBox.querySelector('.mcp-preview-body').innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(previewText)}</code></pre>`;
                    addCopyButtons(resultBox);
                    mcpContainer.appendChild(resultBox);
                }

                if (targetSwarmContainer) {
                    targetSwarmContainer.appendChild(mcpContainer);
                } else {
                    parentNode.appendChild(mcpContainer);
                }
            });
        } else {
            const cloneMcp = tmplMcp.content.cloneNode(true);
            const mcpContainer = cloneMcp.querySelector('.mcp-container');
            mcpContainer.classList.add('calling');
            if (callId) mcpContainer.setAttribute('data-call-id', callId);

            mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolCall') || 'TOOL CALL';
            const mcpContent = mcpContainer.querySelector('.mcp-content');
            
            let displayToolMsg = cleanMessage;
            if (displayToolMsg.includes('Calling MCP Tool:')) {
                displayToolMsg = displayToolMsg.replace(/🛠️ \*\*Calling MCP Tool:\*\* /g, '').replace(/```json\n/g, '').replace(/\n```/g, '');
            }
            mcpContent.innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(displayToolMsg)}</code></pre>`;
            addCopyButtons(mcpContent);

            if (targetSwarmContainer) {
                targetSwarmContainer.appendChild(mcpContainer);
            } else {
                parentNode.appendChild(mcpContainer);
            }
        }

        if (!wrapper && !targetSwarmContainer) {
            if (turnIndex !== null && !parentNode.querySelector('.message-meta-row')) {
                const metaRow = createMetaRow(turnIndex, timestamp, sender, "", null, parentNode);
                if (metaRow) parentNode.appendChild(metaRow);
            }
            UIElements.chatWindow.appendChild(parentNode);
            wrapper = parentNode;
        }
    }

    return wrapper;
}