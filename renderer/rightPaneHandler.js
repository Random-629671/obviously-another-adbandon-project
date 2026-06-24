let modelParamsData = {};
let configData = {};

export async function initRightPane() {
    const providerSelect = document.getElementById('right-pane-provider-select');
    const modelSelect = document.getElementById('right-pane-model-select');
    const paramsContainer = document.getElementById('right-pane-parameters-container');
    const saveButton = document.getElementById('right-pane-save-button');

    // 1. Tải cấu hình thời gian thực từ API IPC Electron
    modelParamsData = await window.electronAPI.getConfigFile('model_param.json');
    configData = await window.electronAPI.getConfig();

    if (!modelParamsData) {
        paramsContainer.innerHTML = 'Error loading model parameters.';
        return;
    }

    // Gán dữ liệu cho Provider
    if (configData && configData.provider) {
        providerSelect.value = configData.provider;
    }

    // 2. Điền dữ liệu vào dropdown Models dựa theo các khoá trong model_param.json
    populateModelDropdown();

    // Xác định Model đang chạy hiện tại
    let activeModel = '';
    if (configData && configData.provider && configData.apis && configData.apis[configData.provider]) {
        activeModel = configData.apis[configData.provider].model;
    }

    if (activeModel && modelParamsData[activeModel]) {
        modelSelect.value = activeModel;
    } else {
        activeModel = modelSelect.value;
    }

    // 3. Kết xuất tham số cấu hình của Model tương ứng lên giao diện
    renderParamsAndCapacities(activeModel);

    // Bắt sự kiện khi đổi Provider
    providerSelect.addEventListener('change', () => {
        const selectedProvider = providerSelect.value;
        if (configData && configData.apis && configData.apis[selectedProvider]) {
            const provModel = configData.apis[selectedProvider].model;
            if (modelParamsData[provModel]) {
                modelSelect.value = provModel;
                renderParamsAndCapacities(provModel);
            }
        }
    });

    // Bắt sự kiện đổi Model
    modelSelect.addEventListener('change', () => {
        renderParamsAndCapacities(modelSelect.value);
    });

    // 4. Lưu lại thông số cấu hình của cả hai file: config.json và model_param.json
    saveButton.addEventListener('click', async () => {
        const selectedModel = modelSelect.value;
        const selectedProvider = providerSelect.value;
        const modelConfig = modelParamsData[selectedModel];

        if (!modelConfig) return;

        // Lưu giữ lại các tham số đã nhập
        const paramInputs = paramsContainer.querySelectorAll('.param-input');
        paramInputs.forEach(input => {
            const key = input.dataset.key;
            let val = input.value;
            if (input.type === 'number') {
                val = parseFloat(val);
            } else if (input.type === 'checkbox') {
                val = input.checked;
            } else if (input.tagName.toLowerCase() === 'textarea') {
                try {
                    val = JSON.parse(val);
                } catch (e) {
                    // Giữ dạng chuỗi nếu không parse được json
                }
            }
            modelConfig.params[key] = val;
        });

        // Lưu giữ năng lực (capacity)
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

        // Ghi lại cấu hình model_param.json
        const resModel = await window.electronAPI.saveConfigFile({
            filename: 'model_param.json',
            data: modelParamsData
        });

        // Cập nhật cấu hình config.json (đổi provider chính và model của provider đó)
        if (configData) {
            configData.provider = selectedProvider;
            if (!configData.apis) configData.apis = {};
            if (!configData.apis[selectedProvider]) configData.apis[selectedProvider] = {};
            configData.apis[selectedProvider].model = selectedModel;

            await window.electronAPI.saveConfigFile({
                filename: 'config.json',
                data: configData
            });
        }

        if (resModel.success) {
            saveButton.textContent = 'Applied Successfully!';
        } else {
            saveButton.textContent = 'Apply Failed!';
        }
        setTimeout(() => { saveButton.textContent = 'Apply Model Settings'; }, 2000);
    });

    function populateModelDropdown() {
        modelSelect.innerHTML = '';
        Object.keys(modelParamsData).forEach(modelName => {
            const opt = document.createElement('option');
            opt.value = modelName;
            opt.textContent = modelName;
            modelSelect.appendChild(opt);
        });
    }

    function renderParamsAndCapacities(modelName) {
        paramsContainer.innerHTML = '';
        const modelConfig = modelParamsData[modelName];

        if (!modelConfig) {
            paramsContainer.innerHTML = '<div style="color: #949ba4;">No parameters schema found.</div>';
            toggleMultimodalInterface(false);
            return;
        }

        // Tự động kiểm tra tính multimodal để mở nút đính kèm tập tin ở khung Chat
        const isMultimodal = !!modelConfig.capacity?.isMultimodal;
        toggleMultimodalInterface(isMultimodal);

        // KẾT XUẤT PHẦN CAPACITY
        const capTitle = document.createElement('h5');
        capTitle.textContent = "Năng lực (Capacities)";
        capTitle.style.margin = "10px 0 5px 0";
        paramsContainer.appendChild(capTitle);

        if (modelConfig.capacity) {
            Object.keys(modelConfig.capacity).forEach(key => {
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

        // KẾT XUẤT PHẦN PARAMS THỰC TẾ
        const paramTitle = document.createElement('h5');
        paramTitle.textContent = "Thông số (Params)";
        paramTitle.style.margin = "15px 0 5px 0";
        paramsContainer.appendChild(paramTitle);

        if (modelConfig.params) {
            Object.keys(modelConfig.params).forEach(key => {
                const val = modelConfig.params[key];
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
                } else if (typeof val === 'object' && val !== null) {
                    input = document.createElement('textarea');
                    input.value = JSON.stringify(val, null, 2);
                    input.rows = 3;
                } else {
                    input = document.createElement('input');
                    input.type = 'text';
                    input.value = val || '';
                }
                input.className = 'param-input';
                input.dataset.key = key;

                group.appendChild(label);
                group.appendChild(input);
                paramsContainer.appendChild(group);
            });
        }
    }

    function toggleMultimodalInterface(enable) {
        const container = document.getElementById('multimodal-input-container');
        if (container) {
            container.style.display = enable ? 'block' : 'none';
        }
    }
}