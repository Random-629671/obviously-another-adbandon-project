import { UIElements, escapeHTML, markdownToHTML, addCopyButtons, createMetaRow, enableEditMode } from './domHelpers.js';
import { createSwarmBox } from './swarmBoxRenderer.js';

export function addChatMessage(sender, message, timestamp, thoughts = "", index = null, attachments = [], callId = null, toolCalls = null, toolResult = null, metadata = null) {
    let payload = {
        type: "text",
        content: "",
        meta: {}
    };

    // Chuyển đổi tương thích ngược thông minh từ dữ liệu cũ sang Envelope Scheme tiêu chuẩn
    if (message && typeof message === 'object' && message.type) {
        payload = { ...message };
        if (!payload.meta) payload.meta = {};
    } else {
        payload.content = message || "";
        
        if (toolCalls && toolCalls.length > 0) {
            payload.type = "tool_call";
        } else if (toolResult) {
            payload.type = "tool_result";
        } else if (metadata?.isSwarmInternal) {
            payload.type = "swarm_step";
        } else {
            payload.type = "text";
        }

        payload.meta = {
            callId: callId || toolResult?.id,
            toolName: toolResult?.name || (toolCalls && toolCalls[0]?.name),
            args: toolCalls && toolCalls[0]?.args,
            agentKey: metadata?.agentKey,
            agentName: metadata?.agentName,
            isStepDone: metadata?.isStepDone || false,
        };
    }

    const isSwarm = payload.type === "swarm_step";

    if (isSwarm) {
        const agentName = payload.meta.agentName || "Agent";
        const agentKey = payload.meta.agentKey || `history_${index}_${agentName}`;
        
        let textToDisplay = payload.content || "";
        let agentThoughts = payload.meta.thoughts || thoughts || "";
        if (!agentThoughts && typeof textToDisplay === 'string' && textToDisplay.includes('<think>')) {
            const thinkRegex = /<think>([\s\S]*?)<\/think>/gi;
            textToDisplay = textToDisplay.replace(thinkRegex, (match, p1) => {
                agentThoughts += p1.trim() + "\n";
                return "";
            }).trim();
        }

        if (textToDisplay || agentThoughts) {
            createSwarmBox(agentName, agentKey, 'completed', textToDisplay, agentThoughts, index, timestamp);
        }
        return null;
    }

    const targetAgentKey = payload.meta.agentKey;
    const targetSwarmContainer = targetAgentKey ? UIElements.chatWindow.querySelector(`.swarm-container[data-agent-key="${targetAgentKey}"] .swarm-body`) : null;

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

    let wrapper = null;

    // Phân luồng render thuần tuý bằng Schema Type
    switch (payload.type) {
        case "tool_result": {
            const resultId = payload.meta.callId;
            let matchingCall = null;
            if (targetSwarmContainer) {
                matchingCall = targetSwarmContainer.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`) || targetSwarmContainer.querySelector('.mcp-container.calling:last-of-type');
            } else if (resultId) {
                matchingCall = UIElements.chatWindow.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`);
            } else {
                matchingCall = UIElements.chatWindow.querySelector('.mcp-container.calling:last-of-type');
            }

            const previewText = payload.content || "";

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

            wrapper = document.createElement('div');
            wrapper.classList.add('message', sender);
            if (turnIndex !== null) wrapper.dataset.index = turnIndex;
            wrapper.appendChild(mcpContainer);

            if (turnIndex !== null) {
                const metaRow = createMetaRow(turnIndex, timestamp, sender, "", null, wrapper);
                if (metaRow) wrapper.appendChild(metaRow);
            }

            UIElements.chatWindow.appendChild(wrapper);
            return wrapper;
        }

        case "tool_call": {
            const tmplMcp = document.getElementById('tmpl-mcp-container');
            const parentNode = targetSwarmContainer || document.createElement('div');
            if (!targetSwarmContainer) {
                parentNode.classList.add('message', sender);
                if (turnIndex !== null) parentNode.dataset.index = turnIndex;
            }

            const cloneMcp = tmplMcp.content.cloneNode(true);
            const mcpContainer = cloneMcp.querySelector('.mcp-container');
            mcpContainer.classList.add('calling');
            mcpContainer.setAttribute('data-call-id', payload.meta.callId);

            mcpContainer.querySelector('.mcp-header').textContent = window.getString('mcpToolCall') || 'TOOL CALL';
            const formattedArgs = typeof payload.meta.args === 'string' ? payload.meta.args : JSON.stringify(payload.meta.args, null, 2);
            const formattedMsg = `🛠️ ${payload.meta.toolName}\n${formattedArgs}`;
            const mcpContent = mcpContainer.querySelector('.mcp-content');
            mcpContent.innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(formattedMsg)}</code></pre>`;
            addCopyButtons(mcpContent);

            if (targetSwarmContainer) {
                targetSwarmContainer.appendChild(mcpContainer);
            } else {
                parentNode.appendChild(mcpContainer);
            }

            if (!targetSwarmContainer) {
                if (turnIndex !== null && !parentNode.querySelector('.message-meta-row')) {
                    const metaRow = createMetaRow(turnIndex, timestamp, sender, "", null, parentNode);
                    if (metaRow) parentNode.appendChild(metaRow);
                }
                UIElements.chatWindow.appendChild(parentNode);
                wrapper = parentNode;
            }
            return wrapper;
        }

        default: { // Xử lý các loại "text", "thought", "error", "warning", "info"
            let messageTypeClass = "";
            if (payload.type === "error" || payload.type === "warning" || payload.type === "info") {
                messageTypeClass = payload.type;
            }

            const hasTextContent = typeof payload.content === 'string' && payload.content.trim().length > 0 && payload.content.trim() !== '...' && payload.content.trim() !== '[Calling tool...]';
            const hasThoughts = (payload.type === "thought" && typeof payload.content === 'string' && payload.content.trim().length > 0) || (thoughts && thoughts.trim().length > 0);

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

                const displayedThoughts = payload.type === "thought" ? payload.content : thoughts;
                const hasThoughtsContent = typeof displayedThoughts === 'string' && displayedThoughts.trim().length > 0;

                if (hasThoughtsContent && sender === 'bot') {
                    thoughtContainer.style.display = 'block';
                    if (payload.type === "text" && hasTextContent) {
                        thoughtContainer.classList.add('collapsed');
                    }
                    const thoughtContent = thoughtContainer.querySelector('.thought-content');
                    if (thoughtContent) {
                        thoughtContent.innerHTML = markdownToHTML(displayedThoughts);
                        addCopyButtons(thoughtContent);
                    }
                } else {
                    thoughtContainer.style.display = 'none';
                }
            }

            const textNode = wrapper.querySelector('.message-text');
            if (textNode) {
                if (sender === 'bot') {
                    if (hasTextContent) {
                        textNode.innerHTML = markdownToHTML(payload.content);
                        addCopyButtons(textNode);
                        textNode.style.display = 'block';
                    } else {
                        textNode.innerHTML = '';
                        textNode.style.display = 'none';
                    }
                } else {
                    textNode.textContent = payload.content;
                    textNode.style.display = 'block';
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

            if (bubble) {
                const isThoughtInsideBubble = thoughtContainer && bubble.contains(thoughtContainer);
                const shouldShowBubble = hasTextContent || (isThoughtInsideBubble && hasThoughts);
                bubble.style.display = shouldShowBubble ? 'block' : 'none';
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
                    const textToEdit = textNode ? textNode.textContent : payload.content;
                    enableEditMode(wrapper, isNaN(currentIdx) ? turnIndex : currentIdx, textToEdit, sender);
                };
            }

            const timeSpan = metaRow ? metaRow.querySelector('.time');
            if (timeSpan) {
                const timeVal = timestamp ? new Date(timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
                timeSpan.textContent = timeVal;
            }

            if (sender === 'system' && !timestamp) {
                metaRow?.remove();
            }

            UIElements.chatWindow.appendChild(cloneMsg);
            return wrapper;
        }
    }
}