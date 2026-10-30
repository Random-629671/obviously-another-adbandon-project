const fs = require('fs-extra');
const path = require('path');
const log = require('../../../core/logger.js');
const { resolveInWorkspace } = require('../workspaceGuard.js');

const TOOL_NAME = 'read_workspace_file';

const definition = {
  name: TOOL_NAME,
  enabled: true,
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
  }
};

function execute(args) {
  return new Promise((resolve, reject) => {
    let absolutePath;
    try {
      const paths = resolveInWorkspace(args?.relative_path, 'mcpInternalTools.read_workspace_file');
      absolutePath = paths.absolutePath;
    } catch (err) {
      return reject(err);
    }

    const relPath = args.relative_path;

    if (!fs.existsSync(absolutePath)) {
      const err = new Error(`File not found: ${relPath}`);
      log.warn("[mcpInternalTools.read_workspace_file] Không tìm thấy file:", relPath);
      return reject(err);
    }

    fs.stat(absolutePath, (statErr, stats) => {
      if (statErr) {
        log.warn("[mcpInternalTools.read_workspace_file] Lỗi đọc metadata file:", statErr);
        return reject(new Error(`Failed to read file metadata: ${statErr.message}`));
      }

      const MAX_FILE_SIZE = 2 * 1024 * 1024; 
      if (stats.size > MAX_FILE_SIZE) {
        const err = new Error(`Access denied: File '${relPath}' is too large (${(stats.size / 1024 / 1024).toFixed(2)}MB). Limit is 2MB.`);
        log.warn("[mcpInternalTools.read_workspace_file] File vượt quá kích thước 2MB:", relPath);
        return reject(err);
      }

      const ext = path.extname(absolutePath).toLowerCase();
      const binaryExtensions = [
        '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.tar', '.gz',
        '.rar', '.7z', '.exe', '.dll', '.so', '.dylib', '.mp3', '.mp4', '.wav', '.woff', '.woff2'
      ];
      if (binaryExtensions.includes(ext)) {
        const err = new Error(`Access denied: Binary file types (${ext}) cannot be read as plain text.`);
        log.warn("[mcpInternalTools.read_workspace_file] File nhị phân không thể đọc dưới dạng text:", ext);
        return reject(err);
      }

      fs.readFile(absolutePath, 'utf8', (err, content) => {
        if (err) {
          log.alert("[mcpInternalTools.read_workspace_file] Lỗi đọc file:", err);
          return reject(new Error(`Failed to read file: ${err.message}`));
        }
        resolve({
          content: [{ type: "text", text: content }]
        });
      });
    });
  });
}

module.exports = {
  name: TOOL_NAME,
  requiresWorkspace: true,
  definition,
  execute
};