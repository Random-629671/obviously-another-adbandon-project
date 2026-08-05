let isInitialized = false;
let currentSection = 'config';
let activePersonaPath = '';

const sectionFiles = {
    config: 'config.json',
    constants: 'projectConstants.json',
    notebook: 'notebook.json'
};

function renderRecursiveConfigFields(obj, container, path = []) {
    Object.keys(obj).forEach(key => {
        const val = obj[key];
        const currentPath = path.concat(key);

        if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
            const parentLabel = document.createElement('span');
            parentLabel.className = 'nested-label';
            parentLabel.textContent = key.replace(/_/g, ' ');
            container.appendChild(parentLabel);

            const nestedDiv = document.createElement('div');
            nestedDiv.className = 'nested-container';
            
            container.appendChild(nestedDiv);
            renderRecursiveConfigFields(val, nestedDiv, currentPath);
        } else {
            const fieldContainer = document.createElement('div');
            fieldContainer.className = 'config-field';

            const keyLabel = document.createElement('label');
            keyLabel.className = 'config-key';
            keyLabel.textContent = key.replace(/_/g, ' ');

            let input;
            if (Array.isArray(val)) {
                input = document.createElement('textarea');
                input.value = JSON.stringify(val, null, 2);
                input.rows = 3;
            } else if (typeof val === 'boolean') {
                input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = val;
            } else {
                input = document.createElement('input');
                input.type = 'text';
                input.value = val !== undefined ? val : '';
            }
            input.className = 'config-value-input';
            input.dataset.keyPath = JSON.stringify(currentPath);

            fieldContainer.appendChild(keyLabel);
            fieldContainer.appendChild(input);
            container.appendChild(fieldContainer);
        }
    });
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

        renderRecursiveConfigFields(data, container);
    }
}

async function renderPersonaManager(container) {
    container.innerHTML = '';

    // 1. Lấy danh sách các tệp Persona khả dụng và trạng thái active hiện tại
    const personas = await window.electronAPI.getAvailablePersonas();
    const sysConfig = await window.electronAPI.getConfigFile('config.json');
    const currentPersonaPath = sysConfig?.activePersona || 'data/prompt/persona.json';

    // Tạo khối lựa chọn Persona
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

    // Thêm tuỳ chọn "Không có Persona"
    const optNone = document.createElement('option');
    optNone.value = 'none';
    optNone.textContent = '🚫 No Persona (Support/Generic Mode)';
    if (currentPersonaPath === 'none') optNone.selected = true;
    select.appendChild(optNone);

    // Điền các file persona quét được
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

    // Vùng hiển thị cấu trúc nội dung của Persona được chọn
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

    renderRecursiveConfigFields(data, container, [personaPath]);
}

async function saveChanges() {
    const saveBtn = document.getElementById('config-save-button');
    saveBtn.textContent = 'Saving...';

    if (currentSection === 'persona') {
        const selectEl = document.getElementById('persona-file-select');
        const selectedPersonaPath = selectEl ? selectEl.value : 'none';

        // 1. Lưu đường dẫn active mới vào config.json
        const sysConfig = await window.electronAPI.getConfigFile('config.json');
        sysConfig.activePersona = selectedPersonaPath;
        await window.electronAPI.saveConfigFile({ filename: 'config.json', data: sysConfig });

        // 2. Chỉnh sửa chi tiết thuộc tính của Persona file nếu không phải 'none'
        if (selectedPersonaPath !== 'none') {
            const inputs = document.querySelectorAll('#persona-editor-fields .config-value-input');
            const personaData = {};

            inputs.forEach(input => {
                const fullPath = JSON.parse(input.dataset.keyPath);
                const fieldsPath = fullPath.slice(1); // Bỏ qua phần tử đầu tiên (đường dẫn tệp)
                let value = input.value;

                if (input.type === 'checkbox') {
                    value = input.checked;
                } else if (input.tagName.toLowerCase() === 'textarea') {
                    try { value = JSON.parse(value); } catch (e) {}
                } else {
                    if (value !== "" && typeof value === 'string' && value.trim() !== "" && !isNaN(value)) {
                        const num = Number(value);
                        if (Number.isSafeInteger(num) || !isNaN(num)) {
                            value = num;
                        }
                    }
                }
                setNestedValue(personaData, fieldsPath, value);
            });

            const res = await window.electronAPI.saveConfigFile({ filename: selectedPersonaPath, data: personaData });
            if (res.success) {
                saveBtn.textContent = 'Saved!';
            } else {
                saveBtn.textContent = 'Save Failed!';
            }
        } else {
            saveBtn.textContent = 'Saved Path!';
        }
    } else {
        // Lưu cấu hình file JSON thông thường
        const filename = sectionFiles[currentSection];
        const inputs = document.querySelectorAll('#config-view .config-value-input');
        const data = {};

        inputs.forEach(input => {
            const keyPath = JSON.parse(input.dataset.keyPath);
            let value = input.value;

            if (input.type === 'checkbox') {
                value = input.checked;
            } else if (input.tagName.toLowerCase() === 'textarea') {
                try { value = JSON.parse(value); } catch (e) {}
            } else {
                if (value !== "" && typeof value === 'string' && value.trim() !== "" && !isNaN(value)) {
                    const num = Number(value);
                    if (Number.isSafeInteger(num) || !isNaN(num)) {
                        value = num;
                    }
                }
            }
            setNestedValue(data, keyPath, value);
        });

        const result = await window.electronAPI.saveConfigFile({ filename, data });
        if (result.success) {
            saveBtn.textContent = 'Saved!';
        } else {
            saveBtn.textContent = 'Save Failed!';
        }
    }

    setTimeout(() => { saveBtn.textContent = 'Save Changes'; }, 2000);
}

function setNestedValue(obj, path, value) {
    let current = obj;
    for (let i = 0; i < path.length - 1; i++) {
        const part = path[i];
        if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
            return; 
        }
        if (!current[part]) current[part] = {};
        current = current[part];
    }
    const lastPart = path[path.length - 1];
    if (lastPart !== '__proto__' && lastPart !== 'constructor' && lastPart !== 'prototype') {
        current[lastPart] = value;
    }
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