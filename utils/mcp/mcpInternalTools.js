const internalModule = require('./internal/index.js');
const toolReadFile = require('./internal/tool/toolReadFile.js');
const toolWriteFile = require('./internal/tool/toolWriteFile.js');
const toolPatchFile = require('./internal/tool/toolPatchFile.js');
const toolGrepSearch = require('./internal/tool/toolGrepSearch.js');
const toolNotebook = require('./internal/tool/toolNotebook.js');
const { toolDefinitions } = require('./internal/definitions.js');

const TOOL_ALIAS_MAP = {
    read_workspace_file: toolReadFile,
    read_file: toolReadFile,
    toolReadFile: toolReadFile,

    write_workspace_file: toolWriteFile,
    write_file: toolWriteFile,
    toolWriteFile: toolWriteFile,

    patch_workspace_file: toolPatchFile,
    patch_file: toolPatchFile,
    toolPatchFile: toolPatchFile,

    grep_workspace_search: toolGrepSearch,
    grep_search: toolGrepSearch,
    toolGrepSearch: toolGrepSearch,

    update_user_notebook: toolNotebook,
    notebook: toolNotebook,
    toolNotebook: toolNotebook
};

function hasTool(name) {
    if (!name || typeof name !== 'string') return false;
    if (TOOL_ALIAS_MAP[name]) return true;
    if (typeof internalModule.hasTool === 'function') {
        return internalModule.hasTool(name);
    }
    return false;
}

function normalizeArgs(toolName, args = {}) {
    const normalized = { ...args };

    if (!normalized.relative_path) {
        normalized.relative_path = normalized.path || normalized.file_path || '';
    }

    if (toolName.includes('patch')) {
        if (!normalized.search_block) {
            normalized.search_block = normalized.find || normalized.search || '';
        }
        if (!normalized.replace_block) {
            normalized.replace_block = normalized.replace || '';
        }
    }

    return normalized;
}

async function executeTool(name, args = {}) {
    const handler = TOOL_ALIAS_MAP[name];

    if (handler && typeof handler.execute === 'function') {
        const normalizedArgs = normalizeArgs(name, args);
        try {
            const rawResult = await handler.execute(normalizedArgs);
            const textResult = typeof rawResult === 'string' ? rawResult : JSON.stringify(rawResult, null, 2);
            return {
                content: [
                    {
                        type: 'text',
                        text: textResult
                    }
                ],
                isError: false
            };
        } catch (err) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error executing '${name}': ${err.message}`
                    }
                ],
                isError: true
            };
        }
    }

    if (typeof internalModule.executeTool === 'function') {
        return internalModule.executeTool(name, args);
    }

    throw new Error(`Tool '${name}' is disabled or not found in registered MCP tools`);
}

function getTools() {
    if (typeof internalModule.getTools === 'function') {
        return internalModule.getTools();
    }
    return toolDefinitions;
}

module.exports = {
    ...internalModule,
    hasTool,
    executeTool,
    getTools,
    TOOL_ALIAS_MAP
};