const fs = require('fs');
const path = require('path');
const mcpInternalTools = require('../internal/index.js');
const projectConstantsHandler = require('../../config/projectConstantsHandler.js');

const CONFIG_FILE = path.join(__dirname, '../../../config.json');

function getProxyPort() {
  const constants = projectConstantsHandler.getConstantsSync();
  let port = constants.mcp?.defaultProxyPort || 3001;
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (raw.mcp_proxy_port) {
        port = parseInt(raw.mcp_proxy_port, 10);
      }
    }
  } catch (e) {}
  return port;
}

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const content = fs.readFileSync(CONFIG_FILE, 'utf8');
      const rootConfig = JSON.parse(content);
      
      mcpInternalTools.updateRuntimeConfig(rootConfig);

      if (rootConfig.mcpServers) {
        const servers = [];
        for (const [id, srv] of Object.entries(rootConfig.mcpServers)) {
          servers.push({
            id,
            name: srv.name || id,
            command: srv.command,
            args: srv.args || [],
            env: srv.env || {},
            enabled: srv.enabled !== false,
            url: srv.url,
            type: srv.type,
            transport: srv.transport
          });
        }
        console.log(`[Proxy] Config adapted from config.json with ${servers.length} servers.`);
        return { servers };
      }
    } catch (e) {
      console.error(`[Proxy] Failed to parse project config.json: ${e.message}`);
    }
  }

  console.log(`[Proxy] No mcpServers config found inside config.json`);
  return { servers: [] };
}

module.exports = {
  CONFIG_FILE,
  getProxyPort,
  loadConfig
};