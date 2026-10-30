const path = require('path');
const log = require('../../core/logger.js');
const { getWorkspacePath } = require('./runtimeConfig.js');

/**
 * Kiểm tra và giải quyết đường dẫn an toàn chống tấn công Path Traversal
 */
function resolveInWorkspace(relPath, callerName = 'mcpInternalTools') {
  const workspacePath = getWorkspacePath();
  if (!workspacePath) {
    const err = new Error("Professional Coding Mode is disabled or active workspace path is not configured.");
    log.warn(`[${callerName}] Coding Mode chưa được bật hoặc thiếu workspace_path.`);
    throw err;
  }

  if (!relPath) {
    const err = new Error("Missing 'relative_path' argument.");
    log.warn(`[${callerName}] Thiếu 'relative_path'.`);
    throw err;
  }

  const resolvedWorkspace = path.resolve(workspacePath);
  const absolutePath = path.resolve(resolvedWorkspace, relPath);
  const workspaceWithSlash = resolvedWorkspace.endsWith(path.sep) ? resolvedWorkspace : resolvedWorkspace + path.sep;

  if (absolutePath !== resolvedWorkspace && !absolutePath.startsWith(workspaceWithSlash)) {
    const err = new Error("Access denied: Cannot access files outside the active workspace.");
    log.alert(`[${callerName}] Truy cập bị từ chối ngoài workspace:`, absolutePath);
    throw err;
  }

  return { workspacePath, resolvedWorkspace, absolutePath };
}

module.exports = {
  resolveInWorkspace
};