const fs = require('fs-extra');
const path = require('path');
const log = require('../../../core/logger.js');
const projectConstantsHandler = require('../../../config/projectConstantsHandler.js');
const { getWorkspacePath } = require('../runtimeConfig.js');

const TOOL_NAME = 'grep_workspace_search';

const definition = {
  name: TOOL_NAME,
  enabled: true,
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
  }
};

/**
 * Tạo bộ so khớp an toàn phòng vệ ReDoS (Regular Expression Denial of Service)
 */
function createSafeMatcher(rawPattern) {
    if (typeof rawPattern !== 'string') {
        throw new Error("Pattern must be a string.");
    }
    if (rawPattern.length > 200) {
        throw new Error("Pattern length exceeds maximum allowed limit (200 characters).");
    }

    const dangerousNestedQuantifiers = /(\([^\)]*[\+\*\{][^\)]*\))[\+\*\{]|(\+[\+\*])|(\*[\+\*])/;
    if (dangerousNestedQuantifiers.test(rawPattern)) {
        log.warn(`[mcpInternalTools.grep_workspace_search] Phát hiện pattern có nguy cơ ReDoS, chuyển sang tìm kiếm chuỗi cố định: ${rawPattern}`);
        const lower = rawPattern.toLowerCase();
        return (line) => line.toLowerCase().includes(lower);
    }

    try {
        const regex = new RegExp(rawPattern, 'i');
        return (line) => regex.test(line);
    } catch (e) {
        const lower = rawPattern.toLowerCase();
        return (line) => line.toLowerCase().includes(lower);
    }
}

function execute(args) {
  return new Promise((resolve, reject) => {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      const err = new Error("Professional Coding Mode is disabled or active workspace path is not configured.");
      log.warn("[mcpInternalTools.grep_workspace_search] Coding mode chưa bật.");
      return reject(err);
    }

    const pattern = args?.pattern;
    if (!pattern) {
      const err = new Error("Missing 'pattern' argument.");
      log.warn("[mcpInternalTools.grep_workspace_search] Thiếu pattern tìm kiếm.");
      return reject(err);
    }

    let matcher;
    try {
      matcher = createSafeMatcher(pattern);
    } catch (patternErr) {
      log.warn("[mcpInternalTools.grep_workspace_search] Pattern không hợp lệ:", patternErr.message);
      return reject(patternErr);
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
    
    const constants = projectConstantsHandler.getConstantsSync();
    const maxWorkspaceMatches = constants.mcp?.maxWorkspaceMatches || 100;

    async function search(currentDir) {
      if (matchCount >= maxWorkspaceMatches) return;

      let files;
      try {
        files = await fs.readdir(currentDir);
      } catch (e) {
        log.warn("[mcpInternalTools.grep_workspace_search] Lỗi đọc thư mục:", currentDir, e);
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
              if (matcher(line)) {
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
      .catch((err) => {
        log.alert("[mcpInternalTools.grep_workspace_search] Lỗi trong quá trình tìm kiếm grep:", err);
        reject(err);
      });
  });
}

module.exports = {
  name: TOOL_NAME,
  requiresWorkspace: true,
  definition,
  execute,
  createSafeMatcher
};