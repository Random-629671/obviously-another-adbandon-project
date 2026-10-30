import { escapeHTML, addCopyButtons } from '../domHelpers.js';
import { getString } from '../../../appContext.js';

export function renderAttachments(attachments, container) {
    if (!container) return;
    const attachmentsList = Array.isArray(attachments) ? attachments : (attachments ? [attachments] : []);
    if (attachmentsList.length === 0) return;

    container.style.display = 'block';

    attachmentsList.forEach(att => {
        if (att.type === 'image') {
            const tmplAtt = document.getElementById('tmpl-attachment-image');
            const cloneAtt = tmplAtt ? tmplAtt.content.cloneNode(true) : null;
            const img = cloneAtt ? cloneAtt.querySelector('img') : document.createElement('img');

            img.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'image/jpeg'};base64,${att.data}` : '');
            img.onload = () => { if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src); };
            img.onclick = () => {
                const win = window.open();
                win.document.write(`<img src="${img.src}" style="max-width:100%; max-height:100%; display:block; margin:auto;" />`);
            };

            if (cloneAtt) container.appendChild(cloneAtt);
            else container.appendChild(img);
        } else if (att.type === 'video') {
            const tmplAtt = document.getElementById('tmpl-attachment-video');
            const cloneAtt = tmplAtt ? tmplAtt.content.cloneNode(true) : null;
            const video = cloneAtt ? cloneAtt.querySelector('video') : document.createElement('video');

            video.src = att.cloudUrl || (att.data ? `data:${att.mimeType || 'video/mp4'};base64,${att.data}` : '');
            video.onloadeddata = () => { if (video.src.startsWith('blob:')) URL.revokeObjectURL(video.src); };

            if (cloneAtt) container.appendChild(cloneAtt);
            else container.appendChild(video);
        } else if (att.type === 'text') {
            const tmplAtt = document.getElementById('tmpl-attachment-text');
            const cloneAtt = tmplAtt ? tmplAtt.content.cloneNode(true) : null;
            const textWrapper = cloneAtt ? cloneAtt.querySelector('.bubble-attachment-text') : document.createElement('div');
            const textHeader = cloneAtt ? cloneAtt.querySelector('.attachment-text-header') : document.createElement('div');
            const textBody = cloneAtt ? cloneAtt.querySelector('.attachment-text-body') : document.createElement('pre');

            const nameLabel = escapeHTML(att.name || getString('attachedCodeFileDefault') || 'Code');
            textHeader.innerHTML = `${getString('attachedCodeFile', nameLabel)} <span class="toggle-indicator">▼</span>`;
            textBody.textContent = att.data || att.text || '';
            addCopyButtons(textWrapper);

            textHeader.onclick = (e) => {
                e.stopPropagation();
                textWrapper.classList.toggle('collapsed');
                const indicator = textHeader.querySelector('.toggle-indicator');
                if (indicator) indicator.textContent = textWrapper.classList.contains('collapsed') ? '▼' : '▲';
            };

            if (cloneAtt) {
                container.appendChild(cloneAtt);
            } else {
                textWrapper.className = 'bubble-attachment-text';
                textHeader.className = 'attachment-text-header';
                textBody.className = 'attachment-text-body';
                textWrapper.appendChild(textHeader);
                textWrapper.appendChild(textBody);
                container.appendChild(textWrapper);
            }
        }
    });
}