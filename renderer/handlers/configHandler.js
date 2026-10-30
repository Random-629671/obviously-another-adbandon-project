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
        await window.electronAPI.saveConfigFile({ filename: 'config.json', data: sysConfig });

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

            const res = await window.electronAPI.saveConfigFile({ filename: selectedPersonaPath, data: freshPersonaData });
            saveBtn.textContent = res.success ? 'Saved!' : 'Save Failed!';
        } else {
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
        saveBtn.textContent = result.success ? 'Saved!' : 'Save Failed!';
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