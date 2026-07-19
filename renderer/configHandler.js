// File: renderer/configHandler.js
import { UIElements } from './uiMng.js';

let isInitialized = false;

async function loadConfigFilesDropdown() {
    const files = await window.electronAPI.getConfigFiles();
    UIElements.configDropdown.innerHTML = '';
    files.forEach(file => {
        const option = document.createElement('option');
        option.value = file;
        option.textContent = file;
        UIElements.configDropdown.appendChild(option);
    });
    if (files.length > 0) {
        displayConfigContent(files[0]);
    }
}

// ĐỆ QUY HIỂN THỊ TRƯỜNG DỮ LIỆU CON LỒNG NHAU TRÊN CẤU HÌNH FILE CONFIG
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

async function displayConfigContent(filename) {
    UIElements.configView.innerHTML = 'Loading...';
    const data = await window.electronAPI.getConfigFile(filename);
    UIElements.configView.innerHTML = '';

    if (!data) {
        UIElements.configView.innerHTML = 'Error loading config file.';
        return;
    }

    renderRecursiveConfigFields(data, UIElements.configView);
}

async function saveChanges() {
    const filename = UIElements.configDropdown.value;
    if (!filename) return;

    const inputs = UIElements.configView.querySelectorAll('.config-value-input');
    const data = {};

    inputs.forEach(input => {
        const keyPath = JSON.parse(input.dataset.keyPath);
        let value = input.value;
        
        if (input.type === 'checkbox') {
            value = input.checked;
        } else if (input.tagName.toLowerCase() === 'textarea') {
            try {
                value = JSON.parse(value);
            } catch (e) {}
        } else {
            // Kiểm tra tính toàn vẹn của chuỗi và kiểu số an toàn
            if (value !== "" && typeof value === 'string' && value.trim() !== "" && !isNaN(value)) {
                const num = Number(value);
                if (Number.isSafeInteger(num) || !isNaN(num)) {
                    value = num;
                }
            }
        }
        
        setNestedValue(data, keyPath, value);
    });

    UIElements.configSaveButton.textContent = 'Saving...';
    const result = await window.electronAPI.saveConfigFile({ filename, data });
    
    if (result.success) {
        UIElements.configSaveButton.textContent = 'Saved!';
    } else {
        UIElements.configSaveButton.textContent = 'Save Failed!';
    }
    setTimeout(() => { UIElements.configSaveButton.textContent = 'Save Changes'; }, 2000);
}

function setNestedValue(obj, path, value) {
    let current = obj;
    for (let i = 0; i < path.length - 1; i++) {
        const part = path[i];
        // Bộ lọc dọn sạch các thuộc tính nhạy cảm để ngăn chặn Prototype Pollution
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

export function initConfig() {
    if (isInitialized) return;

    loadConfigFilesDropdown();

    UIElements.configDropdown.addEventListener('change', (e) => {
        displayConfigContent(e.target.value);
    });

    UIElements.configSaveButton.addEventListener('click', saveChanges);

    isInitialized = true;
}
