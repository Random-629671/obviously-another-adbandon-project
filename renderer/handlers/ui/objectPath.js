export function setNestedValue(obj, path, value) {
    if (!obj || !Array.isArray(path) || path.length === 0) return;
    let current = obj;
    for (let i = 0; i < path.length - 1; i++) {
        const part = path[i];
        if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
            return;
        }
        if (!current[part] || typeof current[part] !== 'object') {
            current[part] = {};
        }
        current = current[part];
    }
    const lastPart = path[path.length - 1];
    if (lastPart !== '__proto__' && lastPart !== 'constructor' && lastPart !== 'prototype') {
        current[lastPart] = value;
    }
}