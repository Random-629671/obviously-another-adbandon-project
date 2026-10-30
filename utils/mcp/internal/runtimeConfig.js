const fs = require('fs-extra');
const path = require('path');
const log = require('../../core/logger.js');

const CONFIG_FILE = path.join(__dirname, '../../../config.json');

// Cache cấu hình runtime được đồng bộ từ Main Process qua REST endpoint /config
let runtimeConfig = null;

function updateRuntimeConfig(newConfig) {
  if (typeof newConfig === 'object' && newConfig !== null) {
    runtimeConfig = { ...(runtimeConfig || {}), ...newConfig };
  }
}

function getRuntimeConfig() {
  return runtimeConfig;
}

/**
 * Lấy workspace_path thuần túy tầng utils (không require ngược lên services/stateManager)
 */
function getWorkspacePath() {
  try {
    // 1. Ưu tiên kiểm tra runtimeConfig được sync qua HTTP REST
    if (runtimeConfig && runtimeConfig.coding_mode_active && runtimeConfig.workspace_path) {
      return runtimeConfig.workspace_path;
    }

    // 2. Fallback kiểm tra từ tệp config.json trên đĩa
    if (fs.existsSync(CONFIG_FILE)) {
      const diskConfig = fs.readJsonSync(CONFIG_FILE);
      if (diskConfig?.coding_mode_active && diskConfig?.workspace_path) {
        return diskConfig.workspace_path;
      }
    }
  } catch (e) {
    log.warn("[runtimeConfig] Lỗi khi lấy workspace path:", e);
  }
  return null;
}

module.exports = {
  CONFIG_FILE,
  updateRuntimeConfig,
  getRuntimeConfig,
  getWorkspacePath
};