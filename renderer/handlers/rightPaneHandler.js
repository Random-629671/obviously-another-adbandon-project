import { renderJsonForm } from './ui/jsonFormRenderer.js';
import { setNestedValue } from './ui/objectPath.js';

let modelParamsData = {};
let configData = {};

function showRightPaneNotification(message, type = 'info', duration = 4000) {
    let toast = document.getElementById('right-pane-toast-notification');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'right-pane-toast-notification';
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

export async function initRightPane() {
    const providerSelect = document.getElementById('right-pane-provider-select');
    const modelSelect = document.getElementById('right-pane-model-select');
    const paramsContainer = document.getElementById('right-pane-parameters-container');
    const saveButton = document.getElementById('right-pane-save-button');

    const addParamBtn = document.getElementById('add-custom-param-button');
    const addParamForm = document.getElementById('add-param-form');
    const confirmAddParamBtn = document.getElementById('confirm-add-param-button');

    modelParamsData = (await window.electronAPI.getConfigFile('model_param.json')) || {};
    configData = (await window.electronAPI.getConfig()) || {};

    if (!modelParamsData || Object.keys(modelParamsData).length === 0) {
        paramsContainer.innerHTML = 'Error loading model parameters.';
        return;
    }

    addParamBtn.addEventListener('click', () => {
        addParamForm.classList.toggle('active');
    });

    confirmAddParamBtn.addEventListener('click', () => {
        const selectedModel = modelSelect.value;
        const key = document.getElementById('new-param-key').value.trim();
        const type = document.getElementById('new-param-type').value;

        if (!key || !selectedModel || !modelParamsData[selectedModel]) return;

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

        const previousModelParams = JSON.parse(JSON.stringify(modelParamsData));
        const previousConfig = JSON.parse(JSON.stringify(configData));

        const freshModelParams = (await window.electronAPI.getConfigFile('model_param.json')) || {};
        const freshConfig = (await window.electronAPI.getConfigFile('config.json')) || {};

        const modelConfig = freshModelParams[selectedModel];
        if (!modelConfig) return;

        modelConfig.params = {};

        const paramInputs = paramsContainer.querySelectorAll('.param-input');
        paramInputs.forEach(input => {
            const keyPath = JSON.parse(input.dataset.keyPath);
            let val = input.value;
            if (input.type === 'number') {
                val = parseFloat(val) || 0;
            } else if (input.type === 'checkbox') {
                val = input.checked;
            } else if (input.tagName.toLowerCase() === 'textarea') {
                try { val = JSON.parse(val); } catch (e) {}
            }

            setNestedValue(modelConfig.params, keyPath, val);
        });

        if (!modelConfig.capacity) modelConfig.capacity = {};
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
            data: freshModelParams
        });

        freshConfig.provider = selectedProvider;
        if (!freshConfig.apis) freshConfig.apis = {};
        if (!freshConfig.apis[selectedProvider]) freshConfig.apis[selectedProvider] = {};
        freshConfig.apis[selectedProvider].model = selectedModel;

        const resConfig = await window.electronAPI.saveConfigFile({
            filename: 'config.json',
            data: freshConfig
        });

        if (resModel.success && resConfig.success) {
            modelParamsData = freshModelParams;
            configData = freshConfig;
            showRightPaneNotification('Đã áp dụng và lưu thiết lập mô hình thành công!', 'success');
            saveButton.textContent = 'Applied Successfully!';
        } else {
            const errDetails = [];
            if (!resModel.success) errDetails.push(`model_param.json: ${resModel.error || 'Failed'}`);
            if (!resConfig.success) errDetails.push(`config.json: ${resConfig.error || 'Failed'}`);
            const fullErrMsg = errDetails.join(' | ');

            showRightPaneNotification(`Lỗi lưu thiết lập mô hình: ${fullErrMsg}`, 'error', 5000);
            saveButton.textContent = 'Apply Failed (Reverted)';

            modelParamsData = previousModelParams;
            configData = previousConfig;

            if (configData.provider) {
                providerSelect.value = configData.provider;
            }
            populateModelDropdown(providerSelect.value);
            modelSelect.value = selectedModel;
            renderParamsAndCapacities(selectedModel);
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
            renderJsonForm(modelConfig.params, paramsContainer, {
                fieldClass: 'param-group',
                inputClass: 'param-input',
                labelClass: '',
                nestedLabelClass: 'nested-label',
                nestedContainerClass: 'nested-container',
                formatLabel: (k) => k,
                handleEmptyObject: true,
                numberStep: (k) => (k.includes('temp') || k.includes('p') ? '0.05' : '1')
            });
        }
    }
}