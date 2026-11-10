import { escapeHTML, addCopyButtons, createMetaRow } from '../domHelpers.js';
import { getString } from '../../../appContext.js';

export function renderToolResultBubble({ payload, sender, turnIndex, timestamp, targetChatContainer, targetSwarmContainer }) {
    const resultId = payload.meta.callId;
    const isError = Boolean(payload.meta?.isError || (typeof payload.content === 'string' && payload.content.startsWith('[ERROR]')));

    let matchingCall = null;
    if (targetSwarmContainer) {
        matchingCall = (resultId && targetSwarmContainer.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`)) || targetSwarmContainer.querySelector('.mcp-container.calling:last-of-type');
    } else if (resultId && targetChatContainer) {
        matchingCall = targetChatContainer.querySelector(`.mcp-container.calling[data-call-id="${resultId}"]`);
    } else if (targetChatContainer) {
        matchingCall = targetChatContainer.querySelector('.mcp-container.calling:last-of-type');
    }

    const previewText = typeof payload.content === 'object' ? JSON.stringify(payload.content, null, 2) : (payload.content || "");
    const headerTitle = isError 
        ? (getString('mcpToolError') || 'TOOL ERROR') 
        : (getString('mcpToolResult') || 'TOOL RESULT');

    if (matchingCall) {
        // Giải phóng trạng thái calling ngay lập tức và gắn cờ hoàn thành/lỗi
        matchingCall.classList.remove('calling');
        matchingCall.classList.add('completed');
        if (isError) {
            matchingCall.classList.add('error');
        }

        const tmplPreview = document.getElementById('tmpl-mcp-result-preview');
        const clonePreview = tmplPreview ? tmplPreview.content.cloneNode(true) : null;

        let resultBox;
        if (clonePreview) {
            resultBox = clonePreview.querySelector('.mcp-result-preview');
        } else {
            resultBox = document.createElement('div');
            resultBox.className = 'mcp-result-preview';
            resultBox.innerHTML = `<div class="mcp-preview-header"></div><div class="mcp-preview-body"></div>`;
        }

        if (resultId) resultBox.setAttribute('data-call-id', resultId);
        if (isError) resultBox.classList.add('error');

        resultBox.querySelector('.mcp-preview-header').textContent = headerTitle;
        resultBox.querySelector('.mcp-preview-body').innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(previewText)}</code></pre>`;

        addCopyButtons(resultBox);
        matchingCall.appendChild(resultBox);

        if (targetChatContainer) {
            const isNearBottom = targetChatContainer.scrollHeight - targetChatContainer.scrollTop - targetChatContainer.clientHeight < 150;
            if (isNearBottom) targetChatContainer.scrollTop = targetChatContainer.scrollHeight;
        }
        return matchingCall.parentElement;
    }

    const tmplMcp = document.getElementById('tmpl-mcp-container');
    const cloneMcp = tmplMcp ? tmplMcp.content.cloneNode(true) : null;
    let mcpContainer;
    if (cloneMcp) {
        mcpContainer = cloneMcp.querySelector('.mcp-container');
    } else {
        mcpContainer = document.createElement('div');
        mcpContainer.className = 'mcp-container';
        mcpContainer.innerHTML = `<div class="mcp-header"></div><div class="mcp-content"></div>`;
    }

    mcpContainer.classList.add('result');
    mcpContainer.classList.add('completed');
    if (isError) {
        mcpContainer.classList.add('error');
    }
    if (resultId) mcpContainer.setAttribute('data-call-id', resultId);

    mcpContainer.querySelector('.mcp-header').textContent = headerTitle;
    const mcpContent = mcpContainer.querySelector('.mcp-content');
    mcpContent.innerHTML = `<pre class="hljs markdown-code-block"><code>${escapeHTML(previewText)}</code></pre>`;
    addCopyButtons(mcpContent);

    if (targetSwarmContainer) {
        targetSwarmContainer.appendChild(mcpContainer);
        return mcpContainer;
    }

    const wrapper = document.createElement('div');
    wrapper.classList.add('message', sender);
    if (turnIndex !== null) wrapper.dataset.index = turnIndex;
    wrapper.appendChild(mcpContainer);

    if (turnIndex !== null) {
        const metaRow = createMetaRow(turnIndex, timestamp, sender, "", null, wrapper);
        if (metaRow) wrapper.appendChild(metaRow);
    }

    if (targetChatContainer) targetChatContainer.appendChild(wrapper);
    return wrapper;
}