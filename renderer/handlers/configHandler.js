import { renderJsonForm } from './ui/jsonFormRenderer.js';
import { setNestedValue } from './ui/objectPath.js';

let isInitialized = false;
let currentSection = 'config';
let activePersonaPath = '';

const sectionFiles = {
    config: 'config.json',
    constants: 'projectConstants.json',
    notebook: 'notebook.json'
};

function showConfigNotification(message, type = 'info', duration = 4000) {
    let toast = document.getElementById('config-toast-notification');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'config-toast-notification';
        toast.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 12px 20px;
            border-radius: 6px;
            font-size: 13px;
            font-weight: 500;
            z-index: 10000;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
            transition: opacity 0.3s ease, transform 0.3s ease;
            max-width: 420px;
            word-break: break-word;
            pointer-events: auto;
        `;
        document.body.appendChild(toast);
    }

    if (type === 'error') {
        toast.style.backgroundColor = '#b71c1c';
        toast.style.color = '#ffffff';
        toast.style.border = '1px solid #ef5350';
        toast.innerHTML = `⚠️ ${message}`;
    } else if (type === 'success') {
        toast.style.backgroundColor = '#1b5e20';
        toast.style.color = '#ffffff';
        toast.style.border = '1px solid #66bb6a';
        toast.innerHTML = `✓ ${message}`;
    } else {
        toast.style.backgroundColor = '#0d47a1';
        toast.style.color = '#ffffff';
        toast.style.border = '1px solid #42a5f5';
        toast.innerHTML = message;
    }

    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';

    clearTimeout(toast.hideTimeout);
    toast.hideTimeout = setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-10px)';
    }, duration);
}

async function loadActiveSection() {
    const container = document.getElementById('config-view');
    if (!container) return;

    container.innerHTML = '<div style="color: var(--text-muted);">Loading configurations...</div>';

    if (currentSection === 'persona') {
        await renderPersonaManager(container);
    } else {
        const filename = sectionFiles[currentSection];
        const data = await window.electronAPI.getConfigFile(filename);
        container.innerHTML = '';

        if (!data) {
            container.innerHTML = '<div style="color: #ff3333; padding: 10px;">Error loading configuration data.</div>';
            return;
        }

        renderJsonForm(data, container);
    }
}

async function renderPersonaManager(container) {
    container.innerHTML = '';

    const personas = await window.electronAPI.getAvailablePersonas();
    const sysConfig = await window.electronAPI.getConfigFile('config.json');
    const currentPersonaPath = sysConfig?.activePersona || 'data/prompt/persona.json';

    const selectorContainer = document.createElement('div');
    selectorContainer.className = 'persona-selector-container';

    const titleLabel = document.createElement('div');
    titleLabel.className = 'config-sidebar-section-title';
    titleLabel.textContent = 'Active Persona File Selection';
    selectorContainer.appendChild(titleLabel);

    const row = document.createElement('div');
    row.className = 'persona-selector-row';

    const select = document.createElement('select');
    select.id = 'persona-file-select';

    const optNone = document.createElement('option');
    optNone.value = 'none';
    optNone.textContent = '🚫 No Persona (Support/Generic Mode)';
    if (currentPersonaPath === 'none') optNone.selected = true;
    select.appendChild(optNone);

    personas.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.path;
        opt.textContent = `🎭 ${p.name}`;
        if (currentPersonaPath === p.path) opt.selected = true;
        select.appendChild(opt);
    });

    row.appendChild(select);
    selectorContainer.appendChild(row);
    container.appendChild(selectorContainer);

    const personaEditArea = document.createElement('div');
    personaEditArea.id = 'persona-editor-fields';
    container.appendChild(personaEditArea);

    select.addEventListener('change', async (e) => {
        const selectedPath = e.target.value;
        activePersonaPath = selectedPath;
        renderPersonaFields(selectedPath, personaEditArea);
    });

    activePersonaPath = currentPersonaPath;
    renderPersonaFields(currentPersonaPath, personaEditArea);
}

async function renderPersonaFields(personaPath, container) {
    container.innerHTML = '';
    if (personaPath === 'none') {
        container.innerHTML = '<div style="color: var(--text-muted); font-style: italic; padding: 15px; border: 1px dashed rgba(255,255,255,0.1); border-radius: 6px; text-align: center;">No Persona mode activated. The system instruction generator will skip assistant bio details.</div>';
        return;
    }

    const data = await window.electronAPI.getConfigFile(personaPath);
    if (!data) {
        container.innerHTML = '<div style="color: #ff3333; padding: 10px;">Failed to load properties of the selected persona file.</div>';
        return;
    }

    renderJsonForm(data, container, { path: [personaPath] });
}

async function saveChanges() {
    const saveBtn = document.getElementById('config-save-button');
    saveBtn.textContent = 'Saving...';

    if (currentSection === 'persona') {
        const selectEl = document.getElementById('persona-file-select');
        const selectedPersonaPath = selectEl ? selectEl.value : 'none';

        const sysConfig = (await window.electronAPI.getConfigFile('config.json')) || {};
        sysConfig.activePersona = selectedPersonaPath;
        const resConfig = await window.electronAPI.saveConfigFile({ filename: 'config.json', data: sysConfig });

        if (!resConfig.success) {
            showConfigNotification(`Lỗi cập nhật cấu hình active persona: ${resConfig.error || 'Thao tác bị từ chối'}`, 'error');
            saveBtn.textContent = 'Save Failed (Reverted)';
            await loadActiveSection();
            setTimeout(() => { saveBtn.textContent = 'Save Changes'; }, 2000);
            return;
        }

        if (selectedPersonaPath !== 'none') {
            const inputs = document.querySelectorAll('#persona-editor-fields .config-value-input');
            const freshPersonaData = (await window.electronAPI.getConfigFile(selectedPersonaPath)) || {};

            inputs.forEach(input => {
                const fullPath = JSON.parse(input.dataset.keyPath);
                const fieldsPath = fullPath.slice(1);
                let value = input.value;

                if (input.type === 'checkbox') {
                    value = input.checked;
                } else if (input.type === 'number') {
                    value = parseFloat(value) || 0;
                } else if (input.tagName.toLowerCase() === 'textarea') {
                    try { value = JSON.parse(value); } catch (e) {}
                }
                setNestedValue(freshPersonaData, fieldsPath, value);
            });

            const resPersona = await window.electronAPI.saveConfigFile({ filename: selectedPersonaPath, data: freshPersonaData });
            if (resPersona.success) {
                showConfigNotification(`Đã lưu tệp persona '${selectedPersonaPath}' thành công!`, 'success');
                saveBtn.textContent = 'Saved!';
            } else {
                showConfigNotification(`Lưu tệp persona thất bại: ${resPersona.error || 'Lỗi không xác định'}`, 'error');
                saveBtn.textContent = 'Save Failed (Reverted)';
                await loadActiveSection();
            }
        } else {
            showConfigNotification('Đã lưu chế độ No Persona vào config.json thành công!', 'success');
            saveBtn.textContent = 'Saved Path!';
        }
    } else {
        const filename = sectionFiles[currentSection];
        const freshData = (await window.electronAPI.getConfigFile(filename)) || {};
        const inputs = document.querySelectorAll('#config-view .config-value-input');

        inputs.forEach(input => {
            const keyPath = JSON.parse(input.dataset.keyPath);
            let value = input.value;

            if (input.type === 'checkbox') {
                value = input.checked;
            } else if (input.type === 'number') {
                value = parseFloat(value) || 0;
            } else if (input.tagName.toLowerCase() === 'textarea') {
                try { value = JSON.parse(value); } catch (e) {}
            }
            setNestedValue(freshData, keyPath, value);
        });

        const result = await window.electronAPI.saveConfigFile({ filename, data: freshData });
        if (result.success) {
            showConfigNotification(`Đã lưu cấu hình '${filename}' thành công!`, 'success');
            saveBtn.textContent = 'Saved!';
        } else {
            showConfigNotification(`Lưu cấu hình '${filename}' thất bại: ${result.error || 'Lỗi không xác định'}`, 'error');
            saveBtn.textContent = 'Save Failed (Reverted)';
            await loadActiveSection();
        }
    }

    setTimeout(() => { saveBtn.textContent = 'Save Changes'; }, 2000);
}

function setupConfigSidebar() {
    const sidebarItems = document.querySelectorAll('.config-sidebar-list li');
    sidebarItems.forEach(item => {
        item.addEventListener('click', () => {
            sidebarItems.forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            currentSection = item.dataset.section;

            const titleEl = document.getElementById('config-editor-title');
            if (titleEl) {
                titleEl.textContent = item.textContent.trim();
            }

            loadActiveSection();
        });
    });
}

export function initConfig() {
    if (isInitialized) return;

    setupConfigSidebar();
    loadActiveSection();

    const saveBtn = document.getElementById('config-save-button');
    if (saveBtn) {
        saveBtn.addEventListener('click', saveChanges);
    }

    isInitialized = true;
}