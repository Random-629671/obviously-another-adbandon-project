const path = require('path');
const log = require('../../../core/logger.js');
const { readJsonSafely, writeJsonSafely } = require('../../../core/storage/jsonSafe.js');

const NOTEBOOK_FILE = path.join(__dirname, '../../../../data/prompt/notebook.json');
const TOOL_NAME = 'update_user_notebook';

const definition = {
  name: TOOL_NAME,
  enabled: true,
  description: "Updates user's profile, relationship status, coding style, or other persistent explicit facts in the notebook. This is immediately updated in the companion's long-term explicit memory.",
  inputSchema: {
    type: "object",
    properties: {
      category: { 
        type: "string", 
        enum: ["user", "myself"], 
        description: "The category of the profile to update (user or myself)." 
      },
      field: { 
        type: "string", 
        description: "The name of the field to update (e.g., fullname, regularname, relationship, coding_style, lifestyle)." 
      },
      value: { 
        type: "string", 
        description: "The new value to assign. For fields that are lists/arrays (such as 'interest' or 'ability'), it adds the value to the list if not already present. For single-value strings, it replaces the existing value." 
      }
    },
    required: ["category", "field", "value"]
  }
};

async function execute(args) {
    if (!args || !args.category || !args.field || args.value === undefined) {
        const err = new Error("Missing category, field, or value in update_user_notebook arguments.");
        log.warn("[mcpInternalTools.update_user_notebook] Thiếu tham số.");
        throw err;
    }

    const category = args.category;
    const field = args.field;
    const value = args.value;

    if (category !== 'user' && category !== 'myself') {
        const err = new Error("Category must be 'user' or 'myself'.");
        log.warn("[mcpInternalTools.update_user_notebook] Thể loại không hợp lệ:", category);
        throw err;
    }

    let notebook = await readJsonSafely(NOTEBOOK_FILE, { user: {}, myself: {} });
    if (!notebook) notebook = { user: {}, myself: {} };
    if (!notebook.user) notebook.user = {};
    if (!notebook.myself) notebook.myself = {};

    const targetCategory = notebook[category];
    const isArrayField = Array.isArray(targetCategory[field]) || field === 'interest' || field === 'ability';

    if (isArrayField) {
        if (!Array.isArray(targetCategory[field])) {
            targetCategory[field] = [];
        }
        const valStr = String(value).trim();
        if (valStr && !targetCategory[field].includes(valStr)) {
            targetCategory[field].push(valStr);
        }
    } else {
        targetCategory[field] = String(value).trim();
    }

    const writeRes = await writeJsonSafely(NOTEBOOK_FILE, notebook);
    if (!writeRes.success) {
        log.alert("[mcpInternalTools.update_user_notebook] Lỗi lưu tệp notebook.json:", writeRes.error);
        throw new Error(`Failed to save notebook.json: ${writeRes.error}`);
    }

    return {
        content: [{
            type: "text",
            text: `Successfully updated companion notebook memory. [${category}][${field}] is now set to ${JSON.stringify(targetCategory[field])}.`
        }]
    };
}

module.exports = {
  name: TOOL_NAME,
  requiresWorkspace: false,
  definition,
  execute
};