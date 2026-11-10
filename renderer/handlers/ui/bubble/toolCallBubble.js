import { escapeHTML, markdownToHTML, addCopyButtons, createMetaRow } from '../domHelpers.js';
import { getString } from '../../../appContext.js';

export function renderToolCallBubble({ payload, sender, turnIndex, timestamp, targetChatContainer, targetSwarmContainer }) {
    const tmplMcp = document.getElementById('tmpl-mcp-container');
    const parentNode = targetSwarmContainer || document.createElement('div');
    if (!targetSwarmContainer) {
        parentNode.classList.add('message', sender);
        if (turnIndex !== null) parentNode.dataset.index = turnIndex;
    }

    const rawContent = typeof payload.content === 'string' ? payload.content.trim() : '';
    const isCallingPlaceholder = rawContent === '' || rawContent === '...' || /^\[Calling .+?\.\.\.\]$/.test(rawContent);

    if (rawContent && !isCallingPlaceholder) {
        const textBubble = document.createElement('div');
        textBubble.className = 'chat-bubble';
        textBubble.style.marginBottom = '6px';

        const textMsg = document.createElement('div');
        textMsg.className = 'message-text';
        textMsg.innerHTML = markdownToHTML(payload.content);
        addCopyButtons(textMsg);

        textBubble.appendChild(textMsg);
        parentNode.appendChild(textBubble);
    }

    let mcpContainer;
    if (tmplMcp) {
        const cloneMcp = tmplMcp.content.cloneNode(true);
        mcpContainer = cloneMcp.querySelector('.mcp-container');
    } else {
        mcpContainer = document.createElement('div');
        mcpContainer.className = 'mcp-container';
        mcpContainer.innerHTML = `<div class="mcp-header"></div><div class="mcp-content"></div>`;
    }

    mcpContainer.classList.add('calling');
    if (payload.meta.callId) {
        mcpContainer.setAttribute('data-call-id', payload.meta.callId);
    }

    mcpContainer.querySelector('.mcp-header').textContent = getString('mcpToolCall') || 'TOOL CALL';
    const formattedArgs = typeof payload.meta.args === 'string' ? payload.meta.args : JSON.stringify(payload.meta.args || {}, null, 2);
    const formattedMsg = `🛠️ ${payload.meta.toolName || 'tool'}\n${formattedArgs}`;
    const mcpContent = mcpContainer.querySelector('.mcp-content');
    mcpContent.innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(formattedMsg)}</code></pre>`;
    addCopyButtons(mcpContent);

    if (targetSwarmContainer) {
        targetSwarmContainer.appendChild(mcpContainer);
    } else {
        parentNode.appendChild(mcpContainer);
    }

    let wrapper = null;
    if (!targetSwarmContainer && targetChatContainer) {
        if (turnIndex !== null && !parentNode.querySelector('.message-meta-row')) {
            const metaRow = createMetaRow(turnIndex, timestamp, sender, "", null, parentNode);
            if (metaRow) parentNode.appendChild(metaRow);
        }
        targetChatContainer.appendChild(parentNode);
        wrapper = parentNode;
    }
    return wrapper || parentNode;
}