const fs = require('fs');
const path = require('path');
const log = require('../../core/logger.js');
const { updateRuntimeConfig, getWorkspacePath } = require('./runtimeConfig.js');

const INTERNAL_SERVER_ID = 'internal-companion-helper';
const INTERNAL_SERVER_NAME = 'Companion Internal Helper';
const TOOLS_DIR = path.join(__dirname, 'tool');

const tools = [];
const toolMap = new Map();

/**
 * Tự động đọc và nạp toàn bộ các công cụ từ thư mục tool/
 */
function loadToolsFromDirectory() {
  tools.length = 0;
  toolMap.clear();

  if (!fs.existsSync(TOOLS_DIR)) {
    log.warn(`[mcpInternalTools] Directory not found: ${TOOLS_DIR}`);
    return;
  }

  const files = fs.readdirSync(TOOLS_DIR);
  for (const file of files) {
    if (file.endsWith('.js')) {
      try {
        const toolPath = path.join(TOOLS_DIR, file);
        const toolModule = require(toolPath);
        if (toolModule && toolModule.name && typeof toolModule.execute === 'function') {
          tools.push(toolModule);
          toolMap.set(toolModule.name, toolModule);
          log.debug(`[mcpInternalTools] Đã nạp động công cụ: ${toolModule.name} từ ${file}`);
        }
      } catch (err) {
        log.alert(`[mcpInternalTools] Lỗi nạp công cụ từ ${file}:`, err);
      }
    }
  }
}

// Nạp các công cụ ban đầu
loadToolsFromDirectory();

function isInternalTool(name) {
  const tool = toolMap.get(name);
  if (!tool) return false;
  if (!tool.requiresWorkspace) return true;
  return !!getWorkspacePath();
}

function handleToolCall(name, args) {
  // Duyệt và gọi công cụ tương ứng
  for (const [toolName, tool] of toolMap.entries()) {
    if (name === toolName) {
      return tool.execute(args);
    }
  }
  
  log.warn("[mcpInternalTools] Tên công cụ nội bộ không xác định:", name);
  return Promise.reject(new Error(`Unknown internal tool: ${name}`));
}

module.exports = {
  isInternalTool,
  handleToolCall,
  updateRuntimeConfig,
  getWorkspacePath,
  INTERNAL_SERVER_ID,
  INTERNAL_SERVER_NAME,
  reloadTools: loadToolsFromDirectory
};

Object.defineProperty(module.exports, 'toolDefinitions', {
  get: function() {
    const workspacePath = getWorkspacePath();
    const isCodingActive = !!workspacePath;
    return tools
      .filter(tool => !tool.requiresWorkspace || isCodingActive)
      .map(tool => ({
        ...tool.definition,
        serverName: INTERNAL_SERVER_NAME,
        serverId: INTERNAL_SERVER_ID
      }));
  },
  enumerable: true,
  configurable: true
});