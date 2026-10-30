const fs = require('fs-extra');
const path = require('path');
const log = require('../../../core/logger.js');
const { resolveInWorkspace } = require('../workspaceGuard.js');

const TOOL_NAME = 'write_workspace_file';

const definition = {
  name: TOOL_NAME,
  enabled: true,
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
  }
};

function execute(args) {
  return new Promise((resolve, reject) => {
    let absolutePath;
    try {
      const paths = resolveInWorkspace(args?.relative_path, 'mcpInternalTools.write_workspace_file');
      absolutePath = paths.absolutePath;
    } catch (err) {
      return reject(err);
    }

    const relPath = args.relative_path;
    const content = args.content;
    if (content === undefined) {
      const err = new Error("Missing 'content' argument.");
      log.warn("[mcpInternalTools.write_workspace_file] Thiếu tham số content.");
      return reject(err);
    }

    const parentDir = path.dirname(absolutePath);
    fs.mkdir(parentDir, { recursive: true }, (dirErr) => {
      if (dirErr) {
        log.alert("[mcpInternalTools.write_workspace_file] Lỗi tạo thư mục cha:", dirErr);
        return reject(new Error(`Failed to create directories: ${dirErr.message}`));
      }

      fs.writeFile(absolutePath, content, 'utf8', (err) => {
        if (err) {
          log.alert("[mcpInternalTools.write_workspace_file] Lỗi ghi file:", err);
          return reject(new Error(`Failed to write file: ${err.message}`));
        }
        resolve({
          content: [{ type: "text", text: `Successfully wrote file to ${relPath}.` }]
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