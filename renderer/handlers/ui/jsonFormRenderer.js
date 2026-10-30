export function renderJsonForm(obj, container, options = {}) {
    if (!obj || typeof obj !== 'object') return;

    const {
        path = [],
        inputClass = 'config-value-input',
        fieldClass = 'config-field',
        labelClass = 'config-key',
        nestedLabelClass = 'nested-label',
        nestedContainerClass = 'nested-container',
        formatLabel = (key) => key.replace(/_/g, ' '),
        handleEmptyObject = false,
        numberStep = (key) => 'any',
        datasetKey = 'keyPath'
    } = options;

    Object.keys(obj).forEach(key => {
        const val = obj[key];
        const currentPath = path.concat(key);

        if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
            if (handleEmptyObject && Object.keys(val).length === 0) {
                const fieldContainer = document.createElement('div');
                fieldContainer.className = fieldClass;

                const keyLabel = document.createElement('label');
                keyLabel.className = labelClass;
                keyLabel.textContent = `${formatLabel(key)} (JSON Object)`;

                const textarea = document.createElement('textarea');
                textarea.className = inputClass;
                textarea.value = '{}';
                textarea.rows = 3;
                textarea.dataset[datasetKey] = JSON.stringify(currentPath);

                fieldContainer.appendChild(keyLabel);
                fieldContainer.appendChild(textarea);
                container.appendChild(fieldContainer);
            } else {
                const parentLabel = document.createElement('span');
                parentLabel.className = nestedLabelClass;
                parentLabel.textContent = formatLabel(key);
                container.appendChild(parentLabel);

                const nestedDiv = document.createElement('div');
                nestedDiv.className = nestedContainerClass;
                container.appendChild(nestedDiv);

                renderJsonForm(val, nestedDiv, { ...options, path: currentPath });
            }
        } else {
            const fieldContainer = document.createElement('div');
            fieldContainer.className = fieldClass;

            const keyLabel = document.createElement('label');
            keyLabel.className = labelClass;
            keyLabel.textContent = formatLabel(key);

            let input;
            if (Array.isArray(val)) {
                input = document.createElement('textarea');
                input.value = JSON.stringify(val, null, 2);
                input.rows = 3;
            } else if (typeof val === 'boolean') {
                input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = val;
            } else if (typeof val === 'number') {
                input = document.createElement('input');
                input.type = 'number';
                input.step = typeof numberStep === 'function' ? numberStep(key) : numberStep;
                input.value = val;
            } else {
                input = document.createElement('input');
                input.type = 'text';
                input.value = val !== undefined && val !== null ? val : '';
            }

            input.className = inputClass;
            input.dataset[datasetKey] = JSON.stringify(currentPath);

            fieldContainer.appendChild(keyLabel);
            fieldContainer.appendChild(input);
            container.appendChild(fieldContainer);
        }
    });
}