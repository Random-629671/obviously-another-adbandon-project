const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '../../../data/logs');
try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}
const DEBUG_LOG_FILE = path.join(LOG_DIR, 'mcp_proxy_debug.log');

function debugLog(...args) {
  const timestamp = new Date().toISOString();
  const message = args.map(a => {
    if (typeof a === 'object') {
      try { return JSON.stringify(a, null, 2); } catch { return String(a); }
    }
    return String(a);
  }).join(' ');

  const logLine = `[${timestamp}] ${message}\n`;
  console.log(`[Proxy] ${message}`);

  fs.appendFile(DEBUG_LOG_FILE, logLine, (err) => {
    if (err) console.error('[Proxy] Failed to write to proxy debug log:', err.message);
  });
}

function debugError(...args) {
  const timestamp = new Date().toISOString();
  const message = args.map(a => {
    if (typeof a === 'object') {
      try { return JSON.stringify(a, null, 2); } catch { return String(a); }
    }
    return String(a);
  }).join(' ');

  const logLine = `[${timestamp}] ERROR: ${message}\n`;
  console.error(`[Proxy ERROR] ${message}`);
  fs.appendFile(DEBUG_LOG_FILE, logLine, (err) => {
    if (err) console.error('[Proxy] Failed to write to proxy debug log:', err.message);
  });
}

function initDebugLog() {
  fs.writeFile(DEBUG_LOG_FILE, `=== MCP Proxy Debug Log Started ${new Date().toISOString()} ===\n`, () => {});
}

module.exports = {
  DEBUG_LOG_FILE,
  debugLog,
  debugError,
  initDebugLog
};