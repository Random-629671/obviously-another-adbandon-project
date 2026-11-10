import { UIElements, markdownToHTML, addCopyButtons, createMetaRow, enableEditMode } from './domHelpers.js';
import { appContext, getString } from '../../appContext.js';

export function createSwarmBox(agentName, agentKey, status = 'completed', content = '', thoughts = '', index = null, timestamp = null) {
    let container = UIElements.chatWindow.querySelector(`.swarm-container[data-agent-key="${agentKey}"]`);
    let statusEl, bodyEl;

    const resolveStatusText = (st) => {
        if (st === 'loading') return '⚡ Processing...';
        if (st === 'cancelled') return '⏹ Cancelled';
        return '✓ Completed';
    };

    if (container) {
        statusEl = container.querySelector('.swarm-status');
        if (status && statusEl) {
            statusEl.textContent = resolveStatusText(status);
            statusEl.className = `swarm-status ${status}`;
        }
        bodyEl = container.querySelector('.swarm-body');
    } else {
        container = document.createElement('div');
        container.className = 'swarm-container';
        container.setAttribute('data-agent-key', agentKey);

        const header = document.createElement('div');
        header.className = 'swarm-header';

        const title = document.createElement('span');
        title.className = 'swarm-title';
        title.textContent = `🤖 SWARM AGENT: ${agentName}`;

        statusEl = document.createElement('span');
        statusEl.className = `swarm-status ${status}`;
        statusEl.textContent = resolveStatusText(status);

        header.appendChild(title);
        header.appendChild(statusEl);

        bodyEl = document.createElement('div');
        bodyEl.className = 'swarm-body';

        container.appendChild(header);
        container.appendChild(bodyEl);
        UIElements.chatWindow.appendChild(container);
    }

    if (thoughts || content) {
        appendSwarmSection(bodyEl, thoughts, content);
    }

    let turnIndex = index;
    if (turnIndex === null || turnIndex === undefined) {
        if (container.dataset.index) {
            turnIndex = parseInt(container.dataset.index, 10);
        } else {
            const existingIndexNodes = UIElements.chatWindow.querySelectorAll('.message[data-index], .swarm-container[data-index]');
            if (existingIndexNodes.length > 0) {
                const lastNode = existingIndexNodes[existingIndexNodes.length - 1];
                const lastIndex = parseInt(lastNode.dataset.index, 10);
                turnIndex = !isNaN(lastIndex) ? lastIndex + 1 : 0;
            } else {
                turnIndex = 0;
            }
        }
    }

    if (turnIndex !== null && turnIndex !== undefined) {
        container.dataset.index = turnIndex;
        if (!container.querySelector('.message-meta-row')) {
            const swarmTextNode = bodyEl.querySelector('.swarm-text') || bodyEl;
            const metaRow = createMetaRow(turnIndex, timestamp, 'bot', content, swarmTextNode, container);
            if (metaRow) {
                metaRow.style.display = 'flex';

                const btnRerun = metaRow.querySelector('.btn-rerun');
                if (btnRerun) btnRerun.onclick = (e) => {
                    e.stopPropagation();
                    const currentIdx = parseInt(container.dataset.index, 10);
                    const actions = appContext.getChatActions();
                    if (actions?.rerun) actions.rerun(isNaN(currentIdx) ? turnIndex : currentIdx);
                };
                const btnDelete = metaRow.querySelector('.btn-delete');
                if (btnDelete) btnDelete.onclick = (e) => {
                    e.stopPropagation();
                    const currentIdx = parseInt(container.dataset.index, 10);
                    const actions = appContext.getChatActions();
                    if (actions?.delete) actions.delete(isNaN(currentIdx) ? turnIndex : currentIdx);
                };
                const btnBranch = metaRow.querySelector('.btn-branch');
                if (btnBranch) btnBranch.onclick = (e) => {
                    e.stopPropagation();
                    const currentIdx = parseInt(container.dataset.index, 10);
                    const actions = appContext.getChatActions();
                    if (actions?.branch) actions.branch(isNaN(currentIdx) ? turnIndex : currentIdx);
                };
                const btnEdit = metaRow.querySelector('.btn-edit');
                if (btnEdit) btnEdit.onclick = (e) => {
                    e.stopPropagation();
                    const currentIdx = parseInt(container.dataset.index, 10);
                    const textToEdit = bodyEl.innerText || content;
                    enableEditMode(container, isNaN(currentIdx) ? turnIndex : currentIdx, textToEdit, 'bot');
                };

                container.appendChild(metaRow);
            }
        }
    }

    return { container, bodyEl, statusEl };
}

export function appendSwarmSection(bodyEl, thoughts = "", content = "") {
    if (thoughts && thoughts.trim()) {
        const thoughtContainer = document.createElement('div');
        thoughtContainer.className = 'thought-container collapsed';

        const thoughtHeader = document.createElement('div');
        thoughtHeader.className = 'thought-header';
        thoughtHeader.textContent = getString('thinkingProcess') || 'THINKING PROCESS';
        thoughtHeader.addEventListener('click', (e) => {
            e.stopPropagation();
            thoughtContainer.classList.toggle('collapsed');
        });

        const thoughtContent = document.createElement('div');
        thoughtContent.className = 'thought-content';
        thoughtContent.innerHTML = markdownToHTML(thoughts.trim());
        addCopyButtons(thoughtContent);

        thoughtContainer.appendChild(thoughtHeader);
        thoughtContainer.appendChild(thoughtContent);
        bodyEl.appendChild(thoughtContainer);
    }

    if (content && content.trim() && content !== "[Calling tool...]") {
        const swarmTextEl = document.createElement('div');
        swarmTextEl.className = 'swarm-text';
        swarmTextEl.innerHTML = markdownToHTML(content);
        addCopyButtons(swarmTextEl);
        bodyEl.appendChild(swarmTextEl);
    }
}

export function updateSwarmStreamChunk(envelope) {
    const meta = envelope.meta || {};
    const agentKey = meta.agentKey || envelope.agentKey || 'agent';
    const agentName = meta.agentName || envelope.agentName || 'Swarm Agent';
    const isStepDone = Boolean(meta.isStepDone || envelope.isStepDone);
    const isCancelled = Boolean(meta.isCancelled || envelope.isCancelled);
    const isThought = Boolean(meta.isThought || envelope.isThought || envelope.type === 'thought');
    const content = envelope.content !== undefined ? envelope.content : (envelope.message || "");

    const targetStatus = isCancelled ? 'cancelled' : (isStepDone ? 'completed' : 'loading');
    const swarm = createSwarmBox(agentName, agentKey, targetStatus);
    const bodyEl = swarm.bodyEl;

    if (isStepDone || isCancelled) {
        if (swarm.statusEl) {
            swarm.statusEl.textContent = isCancelled ? '⏹ Cancelled' : '✓ Completed';
            swarm.statusEl.className = `swarm-status ${targetStatus}`;
        }
        return;
    }

    if (!content) return;

    if (isThought) {
        let lastThoughtContainer = bodyEl.lastElementChild?.classList?.contains('thought-container') 
            ? bodyEl.lastElementChild 
            : null;

        if (!lastThoughtContainer) {
            lastThoughtContainer = document.createElement('div');
            lastThoughtContainer.className = 'thought-container';

            const thoughtHeader = document.createElement('div');
            thoughtHeader.className = 'thought-header';
            thoughtHeader.textContent = getString('thinkingProcess') || 'THINKING PROCESS';
            thoughtHeader.addEventListener('click', (e) => {
                e.stopPropagation();
                lastThoughtContainer.classList.toggle('collapsed');
            });

            const thoughtContent = document.createElement('div');
            thoughtContent.className = 'thought-content';
            thoughtContent._rawText = "";

            lastThoughtContainer.appendChild(thoughtHeader);
            lastThoughtContainer.appendChild(thoughtContent);
            bodyEl.appendChild(lastThoughtContainer);
        }

        const thoughtContent = lastThoughtContainer.querySelector('.thought-content');
        if (thoughtContent) {
            thoughtContent._rawText = (thoughtContent._rawText || "") + content;
            thoughtContent.innerHTML = markdownToHTML(thoughtContent._rawText);
        }
    } else {
        let lastThoughtContainer = bodyEl.lastElementChild?.classList?.contains('thought-container') 
            ? bodyEl.lastElementChild 
            : null;
            
        if (lastThoughtContainer && !lastThoughtContainer.classList.contains('collapsed')) {
            lastThoughtContainer.classList.add('collapsed');
            const thoughtContent = lastThoughtContainer.querySelector('.thought-content');
            if (thoughtContent) {
                addCopyButtons(thoughtContent);
            }
        }

        let lastTextEl = bodyEl.lastElementChild?.classList?.contains('swarm-text')
            ? bodyEl.lastElementChild
            : null;

        if (!lastTextEl) {
            lastTextEl = document.createElement('div');
            lastTextEl.className = 'swarm-text';
            lastTextEl._rawText = "";
            bodyEl.appendChild(lastTextEl);
        }

        lastTextEl._rawText = (lastTextEl._rawText || "") + content;
        lastTextEl.innerHTML = markdownToHTML(lastTextEl._rawText);
        addCopyButtons(lastTextEl);
    }

    if (UIElements.chatWindow) {
        const isNearBottom = UIElements.chatWindow.scrollHeight - UIElements.chatWindow.scrollTop - UIElements.chatWindow.clientHeight < 150;
        if (isNearBottom) {
            UIElements.chatWindow.scrollTop = UIElements.chatWindow.scrollHeight;
        }
    }
}