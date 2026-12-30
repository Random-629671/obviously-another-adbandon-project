import { markdownToHTML, addCopyButtons, enableEditMode } from '../domHelpers.js';
import { renderAttachments } from './attachmentViews.js';
import { appContext, getString } from '../../../appContext.js';

export function renderTextBubble({ payload, sender, turnIndex, timestamp, thoughts, attachments, targetChatContainer }) {
    let wrapper = null;
    let messageTypeClass = "";
    if (payload.type === "error" || payload.type === "warning" || payload.type === "info" || payload.meta?.isError) {
        messageTypeClass = (payload.type === "text" && payload.meta?.isError) ? "error" : payload.type;
    }

    const hasTextContent = payload.type !== "thought"
        && typeof payload.content === 'string'
        && payload.content.trim().length > 0
        && payload.content.trim() !== '...'
        && payload.content.trim() !== '[Calling tool...]';
    const hasThoughts = (payload.type === "thought" && ((typeof payload.content === 'string' && payload.content.trim().length > 0) || (thoughts && thoughts.trim().length > 0)))
        || (thoughts && thoughts.trim().length > 0);

    const tmplMsg = document.getElementById('tmpl-chat-message');
    const cloneMsg = tmplMsg ? tmplMsg.content.cloneNode(true) : null;

    if (cloneMsg) {
        wrapper = cloneMsg.querySelector('.message');
    } else {
        wrapper = document.createElement('div');
        wrapper.className = 'message';
        wrapper.innerHTML = `<div class="chat-bubble"><div class="thought-container" style="display:none;"><div class="thought-header"></div><div class="thought-content"></div></div><div class="message-text"></div><div class="chat-bubble-attachments" style="display:none;"></div></div><div class="message-meta-row"><span class="time"></span></div>`;
    }

    wrapper.classList.add(sender);

    const validTurnIndex = (typeof turnIndex === 'number' && !isNaN(turnIndex)) ? turnIndex : (turnIndex !== null && turnIndex !== undefined ? parseInt(turnIndex, 10) : null);
    if (validTurnIndex !== null && !isNaN(validTurnIndex)) {
        wrapper.dataset.index = validTurnIndex;
    }

    if (messageTypeClass) {
        wrapper.classList.add(messageTypeClass);
    }

    const thoughtContainer = wrapper.querySelector('.thought-container');
    if (thoughtContainer) {
        const headerEl = thoughtContainer.querySelector('.thought-header');
        if (headerEl) {
            headerEl.textContent = getString('thinkingProcess') || '🧠 TIẾN TRÌNH SUY NGHĨ';
        }

        thoughtContainer.addEventListener('click', (e) => {
            e.stopPropagation();
            thoughtContainer.classList.toggle('collapsed');
        });

        const displayedThoughts = payload.type === "thought" ? (payload.content || thoughts) : thoughts;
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
                thoughtContent.dataset.renderedMarkdown = "true";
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

    const attContainer = wrapper.querySelector('.chat-bubble-attachments');
    if (attContainer) {
        renderAttachments(attachments, attContainer);
    }

    const bubble = wrapper.querySelector('.chat-bubble');
    const metaRow = wrapper.querySelector('.message-meta-row');

    if (bubble && metaRow && !wrapper.querySelector('.message-bubble-wrapper')) {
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

    if (sender !== 'system' && metaRow) {
        metaRow.style.display = 'flex';

        const getTargetIndex = () => {
            const raw = wrapper.dataset.index;
            const parsed = parseInt(raw, 10);
            return !isNaN(parsed) ? parsed : validTurnIndex;
        };

        const btnRerun = metaRow.querySelector('.btn-rerun');
        if (btnRerun) btnRerun.onclick = (e) => {
            e.stopPropagation();
            const targetIdx = getTargetIndex();
            if (targetIdx === null || isNaN(targetIdx)) return;
            const actions = appContext.getChatActions();
            if (actions?.rerun) actions.rerun(targetIdx);
        };

        const btnDelete = metaRow.querySelector('.btn-delete');
        if (btnDelete) btnDelete.onclick = (e) => {
            e.stopPropagation();
            const targetIdx = getTargetIndex();
            if (targetIdx === null || isNaN(targetIdx)) return;
            const actions = appContext.getChatActions();
            if (actions?.delete) actions.delete(targetIdx);
        };

        const btnBranch = metaRow.querySelector('.btn-branch');
        if (btnBranch) btnBranch.onclick = (e) => {
            e.stopPropagation();
            const targetIdx = getTargetIndex();
            if (targetIdx === null || isNaN(targetIdx)) return;
            const actions = appContext.getChatActions();
            if (actions?.branch) actions.branch(targetIdx);
        };

        const btnEdit = metaRow.querySelector('.btn-edit');
        if (btnEdit) btnEdit.onclick = (e) => {
            e.stopPropagation();
            const targetIdx = getTargetIndex();
            if (targetIdx === null || isNaN(targetIdx)) return;
            const textToEdit = textNode ? textNode.textContent : payload.content;
            enableEditMode(wrapper, targetIdx, textToEdit, sender);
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

    if (targetChatContainer) targetChatContainer.appendChild(wrapper);
    return wrapper;
}
