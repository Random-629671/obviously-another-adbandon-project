const log = require('../utils/logger.js');
const fileMng = require('../utils/fileMng.js');

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

class McpManager {
    constructor() {
        this.allTools = [];
        this.proxyUrl = "http://localhost:3001";
    }

    async initialize() {
        try {
            const config = await fileMng.readConfig();
            if (config.mcp_proxy_port) {
                this.proxyUrl = `http://localhost:${config.mcp_proxy_port}`;
            }
        } catch (e) {}

        log.info(`[MCP Manager] Connecting to MCP Proxy at ${this.proxyUrl}...`);

        const maxRetries = 40; 
        const intervalMs = 500;
        let retries = 0;
        let isLoadedSuccessfully = false;

        while (retries < maxRetries) {
            try {
                const res = await fetch(`${this.proxyUrl}/tools`);
                if (res.ok) {
                    const data = await res.json();
                    
                    if (data.status === "ready") {
                        this.allTools = data.tools || [];
                        log.info(`[MCP Manager] Connected. Proxy is READY! Registered ${this.allTools.length} tools dynamically.`);
                        isLoadedSuccessfully = true;
                        break;
                    }
                } else {
                    log.warn(`[MCP Manager] Proxy returned HTTP status ${res.status}. Retrying in ${intervalMs}ms...`);
                }
            } catch (err) {
                log.info(`[MCP Manager] Proxy server not reachable yet (Attempt ${retries + 1}/${maxRetries}). Retrying...`);
            }

            retries++;
            await delay(intervalMs);
        }

        if (!isLoadedSuccessfully) {
            log.alert(`[MCP Manager] Timeout or connection failure to MCP Proxy. Proceeding with currently loaded ${this.allTools.length} tools.`);
        }
    }

    getTools() {
        return this.allTools;
    }

    async executeTool(toolName, args) {
        const toolInfo = this.allTools.find(t => t.name === toolName);
        if (!toolInfo) {
            throw new Error(`Tool '${toolName}' not found in registered MCP tools.`);
        }

        const serverId = toolInfo.serverId;

        // KIỂM TRA ĐỘNG TRẠNG THÁI ALIVE CỦA MCP SERVER TRƯỚC KHI THỰC THI
        try {
            const statusRes = await fetch(`${this.proxyUrl}/`);
            if (statusRes.ok) {
                const statusData = await statusRes.json();
                const targetServer = statusData.servers ? statusData.servers.find(s => s.id === serverId) : null;
                if (!targetServer || !targetServer.alive) {
                    throw new Error(`Máy chủ MCP '${toolInfo.serverName}' đang ngoại tuyến hoặc đã bị dừng.`);
                }
            }
        } catch (err) {
            log.warn(`[MCP Manager] Cảnh báo kiểm tra trạng thái MCP: ${err.message}. Tiếp tục gửi yêu cầu.`);
        }

        log.info(`[MCP Manager] Routing tool call '${toolName}' to proxy server '${toolInfo.serverName}' (${serverId})...`);

        try {
            const res = await fetch(`${this.proxyUrl}/mcp?server=${serverId}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: Date.now(),
                    method: 'tools/call',
                    params: {
                        name: toolName,
                        arguments: args
                    }
                })
            });

            if (!res.ok) {
                throw new Error(`Proxy call failed with status ${res.status}`);
            }

            const data = await res.json();
            if (data.error) {
                throw new Error(data.error.message || JSON.stringify(data.error));
            }

            return data.result;
        } catch (err) {
            log.alert(`[MCP Manager] Failed to execute tool '${toolName}' via Proxy`, err.message);
            throw err;
        }
    }

    stopAll() {}
}

module.exports = new McpManager();