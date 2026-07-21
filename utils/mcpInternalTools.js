/**
 * utils/mcpInternalTools.js
 * Quản lý định nghĩa và thực thi của toàn bộ các MCP Tools nội bộ (Workspace & Notebook) [C]
 */

const fs = require('fs-extra');
const path = require('path');
const projectConstantsHandler = require('./projectConstantsHandler');

const CONFIG_FILE = path.join(__dirname, '../config.json');
const NOTEBOOK_FILE = path.join(__dirname, '../data/prompt/notebook.json');
const INTERNAL_SERVER_ID = 'internal-companion-helper';
const INTERNAL_SERVER_NAME = 'Companion Internal Helper';

// 1. Khai báo danh sách Schema của các công cụ nội bộ
const toolDefinitions = [
  {
    name: 'update_user_notebook',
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
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'read_workspace_file',
    description: "Reads the content of a file within the active workspace directory.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        }
      },
      required: ["relative_path"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'write_workspace_file',
    description: "Writes content to a file in the active workspace directory. Creates parent directories if they don't exist.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        content: {
          type: "string",
          description: "The complete content to write to the file."
        }
      },
      required: ["relative_path", "content"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'patch_workspace_file',
    description: "Searches for a specific block of text/code in a workspace file and replaces it with new text/code.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        search_block: {
          type: "string",
          description: "The precise text block to find in the file."
        },
        replace_block: {
          type: "string",
          description: "The new text block to insert instead."
        }
      },
      required: ["relative_path", "search_block", "replace_block"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'grep_workspace_search',
    description: "Performs recursive search for a regex pattern or text across files in the active workspace.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "The plain text string or regex pattern to search for."
        }
      },
      required: ["pattern"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  }
];

function getWorkspacePath() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const configData = fs.readJsonSync(CONFIG_FILE);
      if (configData.coding_mode_active && configData.workspace_path) {
        return configData.workspace_path;
      }
    }
  } catch (e) {
    // Safe error recovery
  }
  return null;
}

function isInternalTool(name) {
  return toolDefinitions.some(tool => tool.name === name);
}

// 2. Logic nghiệp vụ thực thi chi tiết của các công cụ
function handleReadWorkspaceFile(args) {
  return new Promise((resolve, reject) => {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      return reject(new Error("Professional Coding Mode is disabled or active workspace path is not configured."));
    }

    const relPath = args.relative_path;
    if (!relPath) {
      return reject(new Error("Missing 'relative_path' argument."));
    }

    const resolvedWorkspace = path.resolve(workspacePath);
    const absolutePath = path.resolve(resolvedWorkspace, relPath);
    const workspaceWithSlash = resolvedWorkspace.endsWith(path.sep) ? resolvedWorkspace : resolvedWorkspace + path.sep;

    if (absolutePath !== resolvedWorkspace && !absolutePath.startsWith(workspaceWithSlash)) {
      return reject(new Error("Access denied: Cannot read files outside the active workspace."));
    }

    if (!fs.existsSync(absolutePath)) {
      return reject(new Error(`File not found: ${relPath}`));
    }

    fs.stat(absolutePath, (statErr, stats) => {
      if (statErr) {
        return reject(new Error(`Failed to read file metadata: ${statErr.message}`));
      }

      // Giới hạn kích thước đọc tối đa để bảo vệ RAM (Ví dụ: 2MB)
      const MAX_FILE_SIZE = 2 * 1024 * 1024; 
      if (stats.size > MAX_FILE_SIZE) {
        return reject(new Error(`Access denied: File '${relPath}' is too large (${(stats.size / 1024 / 1024).toFixed(2)}MB). Limit is 2MB.`));
      }

      // Chặn các định dạng tệp nhị phân cơ bản để tránh lỗi hiển thị rác và tràn bộ nhớ
      const ext = path.extname(absolutePath).toLowerCase();
      const binaryExtensions = [
        '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.tar', '.gz',
        '.rar', '.7z', '.exe', '.dll', '.so', '.dylib', '.mp3', '.mp4', '.wav', '.woff', '.woff2'
      ];
      if (binaryExtensions.includes(ext)) {
        return reject(new Error(`Access denied: Binary file types (${ext}) cannot be read as plain text.`));
      }

      fs.readFile(absolutePath, 'utf8', (err, content) => {
        if (err) {
          return reject(new Error(`Failed to read file: ${err.message}`));
        }
        resolve({
          content: [{ type: "text", text: content }]
        });
      });
    });
  });
}

function handleWriteWorkspaceFile(args) {
  return new Promise((resolve, reject) => {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      return reject(new Error("Professional Coding Mode is disabled or active workspace path is not configured."));
    }

    const relPath = args.relative_path;
    const content = args.content;
    if (!relPath || content === undefined) {
      return reject(new Error("Missing 'relative_path' or 'content' arguments."));
    }

    const resolvedWorkspace = path.resolve(workspacePath);
    const absolutePath = path.resolve(resolvedWorkspace, relPath);
    const workspaceWithSlash = resolvedWorkspace.endsWith(path.sep) ? resolvedWorkspace : resolvedWorkspace + path.sep;

    if (absolutePath !== resolvedWorkspace && !absolutePath.startsWith(workspaceWithSlash)) {
      return reject(new Error("Access denied: Cannot write files outside the active workspace."));
    }

    const parentDir = path.dirname(absolutePath);
    fs.mkdir(parentDir, { recursive: true }, (dirErr) => {
      if (dirErr) {
        return reject(new Error(`Failed to create directories: ${dirErr.message}`));
      }

      fs.writeFile(absolutePath, content, 'utf8', (err) => {
        if (err) {
          return reject(new Error(`Failed to write file: ${err.message}`));
        }
        resolve({
          content: [{ type: "text", text: `Successfully wrote file to ${relPath}.` }]
        });
      });
    });
  });
}

function handlePatchWorkspaceFile(args) {
  return new Promise((resolve, reject) => {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      return reject(new Error("Professional Coding Mode is disabled or active workspace path is not configured."));
    }

    const relPath = args.relative_path;
    const searchBlock = args.search_block;
    const replaceBlock = args.replace_block;

    if (!relPath || searchBlock === undefined || replaceBlock === undefined) {
      return reject(new Error("Missing 'relative_path', 'search_block', or 'replace_block' arguments."));
    }

    const resolvedWorkspace = path.resolve(workspacePath);
    const absolutePath = path.resolve(resolvedWorkspace, relPath);
    const workspaceWithSlash = resolvedWorkspace.endsWith(path.sep) ? resolvedWorkspace : resolvedWorkspace + path.sep;

    if (absolutePath !== resolvedWorkspace && !absolutePath.startsWith(workspaceWithSlash)) {
      return reject(new Error("Access denied: Cannot patch files outside the active workspace."));
    }

    if (!fs.existsSync(absolutePath)) {
      return reject(new Error(`File not found for patching: ${relPath}`));
    }

    fs.readFile(absolutePath, 'utf8', (err, data) => {
      if (err) {
        return reject(new Error(`Failed to read file: ${err.message}`));
      }

      if (!data.includes(searchBlock)) {
        return reject(new Error(`The search block was not found in ${relPath}. Please make sure spacing, indentation, and content match exactly.`));
      }

      const patchedData = data.replace(searchBlock, replaceBlock);

      fs.writeFile(absolutePath, patchedData, 'utf8', (writeErr) => {
        if (writeErr) {
          return reject(new Error(`Failed to save patched file: ${writeErr.message}`));
        }
        resolve({
          content: [{ type: "text", text: `Successfully patched ${relPath}.` }]
        });
      });
    });
  });
}

function handleGrepWorkspaceSearch(args) {
  return new Promise((resolve, reject) => {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      return reject(new Error("Professional Coding Mode is disabled or active workspace path is not configured."));
    }

    const pattern = args.pattern;
    if (!pattern) {
      return reject(new Error("Missing 'pattern' argument."));
    }

    let regex;
    try {
      regex = new RegExp(pattern, 'i');
    } catch (e) {
      regex = pattern;
    }

    const ignoreList = [
      'node_modules', '.git', 'dist', 'build', 'out', '.venv', 'env', 'venv',
      '__pycache__', 'target', '.next', '.nuxt'
    ];
    const ignoreExtensions = [
      '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.mp4', '.mp3', '.wav',
      '.pdf', '.zip', '.tar', '.gz', '.rar', '.7z', '.exe', '.dll', '.so', '.dylib'
    ];

    let results = [];
    let matchCount = 0;
    
    // Nạp hằng số tối đa tệp tìm kiếm từ constants tập trung [H]
    const constants = projectConstantsHandler.getConstantsSync();
    const maxWorkspaceMatches = constants.mcp?.maxWorkspaceMatches || 100;

    // Giải thuật đệ quy bất đồng bộ Promise-based ngăn chặn block Event Loop hoàn toàn
    async function search(currentDir) {
      if (matchCount >= maxWorkspaceMatches) return;

      let files;
      try {
        files = await fs.readdir(currentDir);
      } catch (e) {
        return;
      }

      for (const file of files) {
        if (matchCount >= maxWorkspaceMatches) break;
        if (ignoreList.includes(file)) continue;

        const fullPath = path.join(currentDir, file);
        let stats;
        try {
          stats = await fs.stat(fullPath);
        } catch (e) {
          continue;
        }

        const relPath = path.relative(workspacePath, fullPath).replace(/\\/g, '/');

        if (stats.isDirectory()) {
          await search(fullPath);
        } else {
          const ext = path.extname(file).toLowerCase();
          if (ignoreExtensions.includes(ext)) continue;

          try {
            const content = await fs.readFile(fullPath, 'utf8');
            const lines = content.split('\n');
            for (let index = 0; index < lines.length; index++) {
              if (matchCount >= maxWorkspaceMatches) break;
              const line = lines[index];
              const matched = (regex instanceof RegExp) ? regex.test(line) : line.includes(regex);
              if (matched) {
                results.push(`File: ${relPath}:${index + 1}\n  | ${line.trim()}`);
                matchCount++;
              }
            }
          } catch (e) {
            // Bỏ qua các tệp không đọc được
          }
        }
      }
    }

    search(workspacePath)
      .then(() => {
        const resultText = results.length > 0 
          ? `Found ${results.length} matches in workspace:\n\n${results.join('\n\n')}`
          : `No matches found for pattern "${pattern}" in workspace.`;

        resolve({
          content: [{ type: "text", text: resultText }]
        });
      })
      .catch(reject);
  });
}

function handleUpdateNotebook(args) {
  return new Promise((resolve, reject) => {
    if (!args || !args.category || !args.field || args.value === undefined) {
      return reject(new Error("Missing category, field, or value in update_user_notebook arguments."));
    }

    const category = args.category;
    const field = args.field;
    const value = args.value;

    if (category !== 'user' && category !== 'myself') {
      return reject(new Error("Category must be 'user' or 'myself'."));
    }

    fs.readFile(NOTEBOOK_FILE, 'utf8', (err, data) => {
      let notebook = { user: {}, myself: {} };
      if (!err && data) {
        try {
          notebook = JSON.parse(data);
        } catch (parseErr) {
          // Safe reset
        }
      }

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

      fs.writeFile(NOTEBOOK_FILE, JSON.stringify(notebook, null, 4), 'utf8', (writeErr) => {
        if (writeErr) {
          return reject(new Error(`Failed to save notebook.json: ${writeErr.message}`));
        }

        resolve({
          content: [{
            type: "text",
            text: `Successfully updated companion notebook memory. [${category}][${field}] is now set to ${JSON.stringify(targetCategory[field])}.`
          }]
        });
      });
    });
  });
}

function handleToolCall(name, args) {
  switch (name) {
    case 'update_user_notebook':
      return handleUpdateNotebook(args);
    case 'read_workspace_file':
      return handleReadWorkspaceFile(args);
    case 'write_workspace_file':
      return handleWriteWorkspaceFile(args);
    case 'patch_workspace_file':
      return handlePatchWorkspaceFile(args);
    case 'grep_workspace_search':
      return handleGrepWorkspaceSearch(args);
    default:
      return Promise.reject(new Error(`Unknown internal tool: ${name}`));
  }
}

module.exports = {
  toolDefinitions,
  isInternalTool,
  handleToolCall,
  INTERNAL_SERVER_ID,
  INTERNAL_SERVER_NAME
};
