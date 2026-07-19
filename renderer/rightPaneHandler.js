let modelParamsData = {};
let configData = {};

export async function initRightPane() {
    const providerSelect = document.getElementById('right-pane-provider-select');
    const modelSelect = document.getElementById('right-pane-model-select');
    const paramsContainer = document.getElementById('right-pane-parameters-container');
    const saveButton = document.getElementById('right-pane-save-button');

    const addParamBtn = document.getElementById('add-custom-param-button');
    const addParamForm = document.getElementById('add-param-form');
    const confirmAddParamBtn = document.getElementById('confirm-add-param-button');

    const codingModeToggle = document.getElementById('coding-mode-toggle');
    const codingModeSettings = document.getElementById('coding-mode-settings');
    const workspacePathInput = document.getElementById('workspace-path-input');
    const browseWorkspaceBtn = document.getElementById('browse-workspace-btn');

    modelParamsData = await window.electronAPI.getConfigFile('model_param.json');
    configData = await window.electronAPI.getConfig();

    if (!modelParamsData) {
        paramsContainer.innerHTML = 'Error loading model parameters.';
        return;
    }

    if (configData) {
        if (codingModeToggle) codingModeToggle.checked = !!configData.coding_mode_active;
        if (workspacePathInput) workspacePathInput.value = configData.workspace_path || "";
        if (codingModeSettings) {
            codingModeSettings.style.display = configData.coding_mode_active ? 'block' : 'none';
        }
    }

    if (codingModeToggle) {
        codingModeToggle.addEventListener('change', () => {
            if (codingModeSettings) {
                codingModeSettings.style.display = codingModeToggle.checked ? 'block' : 'none';
            }
        });
    }

    if (browseWorkspaceBtn) {
        browseWorkspaceBtn.addEventListener('click', async () => {
            try {
                if (window.electronAPI && typeof window.electronAPI.selectDirectory === 'function') {
                    const selectedPath = await window.electronAPI.selectDirectory();
                    if (selectedPath && workspacePathInput) {
                        workspacePathInput.value = selectedPath;
                    }
                } else {
                    const p = prompt("Please enter the absolute workspace path:", workspacePathInput ? workspacePathInput.value : "");
                    if (p !== null && workspacePathInput) {
                        workspacePathInput.value = p;
                    }
                }
            } catch (err) {
                console.error("Failed to select directory:", err);
            }
        });
    }

    addParamBtn.addEventListener('click', () => {
        addParamForm.classList.toggle('active');
    });

    confirmAddParamBtn.addEventListener('click', () => {
        const selectedModel = modelSelect.value;
        const key = document.getElementById('new-param-key').value.trim();
        const type = document.getElementById('new-param-type').value;

        if (!key || !selectedModel) return;

        let defaultValue = "";
        if (type === "number") defaultValue = 1.0;
        else if (type === "boolean") defaultValue = false;
        else if (type === "object") defaultValue = {}; 

        if (!modelParamsData[selectedModel].params) {
            modelParamsData[selectedModel].params = {};
        }

        modelParamsData[selectedModel].params[key] = defaultValue;
        document.getElementById('new-param-key').value = '';
        addParamForm.classList.remove('active');
        renderParamsAndCapacities(selectedModel);
    });

    if (configData && configData.provider) {
        providerSelect.value = configData.provider;
    }

    populateModelDropdown(providerSelect.value);

    let activeModel = '';
    if (configData && configData.provider && configData.apis && configData.apis[configData.provider]) {
        activeModel = configData.apis[configData.provider].model;
    }

    if (activeModel && modelParamsData[activeModel]) {
        modelSelect.value = activeModel;
    } else {
        activeModel = modelSelect.value;
    }

    renderParamsAndCapacities(activeModel);

    providerSelect.addEventListener('change', () => {
        const selectedProvider = providerSelect.value;
        populateModelDropdown(selectedProvider);
        renderParamsAndCapacities(modelSelect.value);
    });

    modelSelect.addEventListener('change', () => {
        renderParamsAndCapacities(modelSelect.value);
    });

    saveButton.addEventListener('click', async () => {
        const selectedModel = modelSelect.value;
        const selectedProvider = providerSelect.value;
        const modelConfig = modelParamsData[selectedModel];

        if (!modelConfig) return;

        modelConfig.params = {};

        const paramInputs = paramsContainer.querySelectorAll('.param-input');
        paramInputs.forEach(input => {
            const keyPath = JSON.parse(input.dataset.keyPath);
            let val = input.value;
            if (input.type === 'number') {
                val = parseFloat(val);
            } else if (input.type === 'checkbox') {
                val = input.checked;
            } else if (input.tagName.toLowerCase() === 'textarea') {
                try { val = JSON.parse(val); } catch (e) {}
            }

            setNestedValue(modelConfig.params, keyPath, val);
        });

        const capacityInputs = paramsContainer.querySelectorAll('.capacity-input');
        capacityInputs.forEach(input => {
            const key = input.dataset.key;
            let val = input.value;
            if (input.type === 'checkbox') {
                val = input.checked;
            }
            modelConfig.capacity[key] = val;
        });

        saveButton.textContent = 'Applying...';

        const resModel = await window.electronAPI.saveConfigFile({
            filename: 'model_param.json',
            data: modelParamsData
        });

        if (configData) {
            configData.provider = selectedProvider;
            if (!configData.apis) configData.apis = {};
            if (!configData.apis[selectedProvider]) configData.apis[selectedProvider] = {};
            configData.apis[selectedProvider].model = selectedModel;

            // Save coding mode values to config.json
            if (codingModeToggle) configData.coding_mode_active = codingModeToggle.checked;
            if (workspacePathInput) configData.workspace_path = workspacePathInput.value.trim();

            await window.electronAPI.saveConfigFile({
                filename: 'config.json',
                data: configData
            });
        }

        if (resModel.success) {
            saveButton.textContent = 'Applied Successfully!';
            // Update Coding Mode visual badge dynamically
            const codingModeBadge = document.getElementById('coding-mode-badge');
            if (codingModeBadge && codingModeToggle) {
                codingModeBadge.style.display = codingModeToggle.checked ? 'inline-block' : 'none';
            }
        } else {
            saveButton.textContent = 'Apply Failed!';
        }
        setTimeout(() => { saveButton.textContent = 'Apply Model Settings'; }, 2000);
    });

    function populateModelDropdown(provider) {
        modelSelect.innerHTML = '';
        Object.keys(modelParamsData).forEach(modelName => {
            const mProvider = modelParamsData[modelName].provider || "";
            if (mProvider.toLowerCase() === provider.toLowerCase()) {
                const opt = document.createElement('option');
                opt.value = modelName;
                opt.textContent = modelName;
                modelSelect.appendChild(opt);
            }
        });
    }

    function renderRecursiveFields(obj, container, path = []) {
        Object.keys(obj).forEach(key => {
            const val = obj[key];
            const currentPath = path.concat(key);

            if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
                // Nếu đối tượng là rỗng (JSON rỗng), cho phép render Textarea nhập JSON thô trực quan
                if (Object.keys(val).length === 0) {
                    const group = document.createElement('div');
                    group.className = 'param-group';

                    const label = document.createElement('label');
                    label.textContent = `${key} (JSON Object)`;

                    const textarea = document.createElement('textarea');
                    textarea.className = 'param-input';
                    textarea.value = '{}';
                    textarea.rows = 3;
                    textarea.dataset.keyPath = JSON.stringify(currentPath);

                    group.appendChild(label);
                    group.appendChild(textarea);
                    container.appendChild(group);
                } else {
                    const parentLabel = document.createElement('span');
                    parentLabel.className = 'nested-label';
                    parentLabel.textContent = key;
                    container.appendChild(parentLabel);

                    const nestedDiv = document.createElement('div');
                    nestedDiv.className = 'nested-container';
                    
                    container.appendChild(nestedDiv);
                    renderRecursiveFields(val, nestedDiv, currentPath);
                }
            } else {
                const group = document.createElement('div');
                group.className = 'param-group';

                const label = document.createElement('label');
                label.textContent = key;

                let input;
                if (typeof val === 'number') {
                    input = document.createElement('input');
                    input.type = 'number';
                    input.step = key.includes('temp') || key.includes('p') ? '0.05' : '1';
                    input.value = val;
                } else if (typeof val === 'boolean') {
                    input = document.createElement('input');
                    input.type = 'checkbox';
                    input.checked = val;
                } else {
                    input = document.createElement('input');
                    input.type = 'text';
                    input.value = val || '';
                }
                input.className = 'param-input';
                input.dataset.keyPath = JSON.stringify(currentPath);

                group.appendChild(label);
                group.appendChild(input);
                container.appendChild(group);
            }
        });
    }

    function renderParamsAndCapacities(modelName) {
        paramsContainer.innerHTML = '';
        const modelConfig = modelParamsData[modelName];

        if (!modelConfig) {
            paramsContainer.innerHTML = '<div style="color: #949ba4;">No parameters found.</div>';
            return;
        }

        const isMultimodal = !!modelConfig.capacity?.isMultimodal;
        const mmInput = document.getElementById('multimodal-input-container');
        if (mmInput) mmInput.style.display = isMultimodal ? 'block' : 'none';

        const capTitle = document.createElement('h5');
        capTitle.textContent = "Capacities";
        capTitle.style.margin = "10px 0 5px 0";
        paramsContainer.appendChild(capTitle);

        if (modelConfig.capacity) {
            Object.keys(modelConfig.capacity).forEach(key => {
                if (key === 'reasoningPath') return;

                const val = modelConfig.capacity[key];
                const group = document.createElement('div');
                group.className = 'param-group';

                const label = document.createElement('label');
                label.textContent = key;

                let input;
                if (typeof val === 'boolean') {
                    input = document.createElement('input');
                    input.type = 'checkbox';
                    input.checked = val;
                } else {
                    input = document.createElement('input');
                    input.type = 'text';
                    input.value = val || '';
                }
                input.className = 'capacity-input';
                input.dataset.key = key;

                group.appendChild(label);
                group.appendChild(input);
                paramsContainer.appendChild(group);
            });
        }

        const paramTitle = document.createElement('h5');
        paramTitle.textContent = "Live Parameters";
        paramTitle.style.margin = "15px 0 5px 0";
        paramsContainer.appendChild(paramTitle);

        if (modelConfig.params) {
            renderRecursiveFields(modelConfig.params, paramsContainer);
        }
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
}
