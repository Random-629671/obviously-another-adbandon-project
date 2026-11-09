const log = require('../../utils/core/logger.js');
const fileMng = require('../../utils/core/fileMng.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');
const agentManager = require('../swarm/agentManager.js');

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function getAuthHeaders() {
    const token = process.env.INTERNAL_AUTH_TOKEN;
    return token ? { 'Authorization': `Bearer ${token}` } : {};
}

class McpManager {
    constructor() {
        this.allTools = [];
        this.proxyUrl = "http://localhost:3001";
        this.runtimeConfig = null;
        this.onNotebookReload = null;
    }

    /**
     * Đăng ký callback khi có thao tác cập nhật notebook từ tool MCP
     */
    setOnNotebookReload(callback) {
        this.onNotebookReload = callback;
    }

    /**
     * Đồng bộ cấu hình hoạt động (workspace_path, coding_mode_active) sang MCP Proxy qua REST API
     */
    async syncConfig(configToSync = null) {
        if (configToSync && typeof configToSync === 'object') {
            this.runtimeConfig = { ...(this.runtimeConfig || {}), ...configToSync };
        }

        let config = this.runtimeConfig;
        if (!config) {
            try {
                config = await fileMng.readConfig();
                this.runtimeConfig = config;
            } catch (e) {}
        }
        if (!config) return false;

        try {
            const res = await fetch(`${this.proxyUrl}/config`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...getAuthHeaders()
                },
                body: JSON.stringify({
                    coding_mode_active: Boolean(config.coding_mode_active),
                    workspace_path: config.workspace_path || null,
                    activeAgentKey: config.activeAgentKey || null
                }),
                signal: AbortSignal.timeout(5000)
            });

            if (res.ok) {
                log.info(`[MCP Manager] Cấu hình runtime đã được đồng bộ sang MCP Proxy.`);
                return true;
            } else {
                log.warn(`[MCP Manager] Đồng bộ cấu hình thất bại, status: ${res.status}`);
            }
        } catch (err) {
            log.warn(`[MCP Manager] Lỗi khi gửi cấu hình tới MCP Proxy: ${err.message}`);
        }
        return false;
    }

    async initialize() {
        const constants = projectConstantsHandler.getConstantsSync();
        const defaultPort = constants.mcp?.defaultProxyPort || 3001;
        this.proxyUrl = `http://localhost:${defaultPort}`;

        try {
            const config = await fileMng.readConfig();
            this.runtimeConfig = config;
            if (config.mcp_proxy_port) {
                this.proxyUrl = `http://localhost:${config.mcp_proxy_port}`;
            }
        } catch (e) {}

        log.info(`[MCP Manager] Connecting to MCP Proxy at ${this.proxyUrl}...`);

        const maxRetries = constants.mcp?.initRetryAttempts || 10; 
        const intervalMs = constants.mcp?.initRetryIntervalMs || 1000;
        let retries = 0;
        let isLoadedSuccessfully = false;

        while (retries < maxRetries) {
            try {
                await this.syncConfig();

                const res = await fetch(`${this.proxyUrl}/tools`, { 
                    headers: {
                        ...getAuthHeaders()
                    },
                    signal: AbortSignal.timeout(10000) 
                });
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

    /**
     * Lấy trạng thái sức khỏe và danh sách servers từ MCP Proxy
     */
    async getProxyStatus() {
        try {
            const res = await fetch(`${this.proxyUrl}/`, {
                headers: {
                    ...getAuthHeaders()
                },
                signal: AbortSignal.timeout(5000)
            });

            if (res.ok) {
                const data = await res.json();
                return {
                    online: true,
                    status: data.status || 'ready',
                    servers: data.servers || []
                };
            }
            return {
                online: false,
                status: 'error',
                statusCode: res.status,
                servers: []
            };
        } catch (err) {
            return {
                online: false,
                status: 'offline',
                error: err.message,
                servers: []
            };
        }
    }

    /**
     * Lấy danh sách công cụ đã được lọc theo thuộc tính enabled và whitelist MCP của Agent (nếu có)
     * Tự động ẩn 4 công cụ lập trình nếu Coding Mode không được kích hoạt
     */
    getTools(agentKey = null) {
        let config = null;
        try {
            const stateManager = require('../session/stateManager.js');
            const state = typeof stateManager.getState === 'function' ? stateManager.getState() : stateManager.state;
            config = state?.config;
        } catch (e) {}

        if (!config) {
            config = this.runtimeConfig || (fileMng.readConfigSync ? fileMng.readConfigSync() : {}) || {};
        }

        const isCodingModeActive = Boolean(config.coding_mode_active && config.workspace_path);

        const codingTools = [
            'read_workspace_file',
            'write_workspace_file',
            'patch_workspace_file',
            'grep_workspace_search'
        ];

        let tools = this.allTools.map(tool => {
            let enabled = tool.enabled !== undefined ? tool.enabled : true;
            if (codingTools.includes(tool.name)) {
                enabled = isCodingModeActive;
            }
            return { ...tool, enabled };
        }).filter(tool => tool.enabled === true);

        const targetAgentKey = agentKey || config.activeAgentKey;
        if (targetAgentKey) {
            try {
                const agent = agentManager.getAgentSync(targetAgentKey);
                if (agent) {
                    const allowed = agent.allowedMcpServers || agent.allowedMcpTools || agent.mcp;
                    if (Array.isArray(allowed) && !allowed.includes('*')) {
                        tools = tools.filter(tool => {
                            const sId = tool.serverId;
                            const sName = tool.serverName;
                            const tName = tool.name;
                            return allowed.includes(sId) || allowed.includes(sName) || allowed.includes(tName);
                        });
                    }
                }
            } catch (err) {
                log.warn(`[MCP Manager] Cảnh báo khi lọc công cụ MCP theo đặc vụ '${targetAgentKey}': ${err.message}`);
            }
        }

        return tools;
    }

    async executeTool(toolName, args) {
        const availableTools = this.getTools();
        const toolInfo = availableTools.find(t => t.name === toolName);
        if (!toolInfo) {
            throw new Error(`Tool '${toolName}' is disabled or not found in registered MCP tools.`);
        }

        const serverId = toolInfo.serverId;

        if (serverId !== 'internal-companion-helper') {
            try {
                const statusRes = await fetch(`${this.proxyUrl}/`, { 
                    headers: {
                        ...getAuthHeaders()
                    },
                    signal: AbortSignal.timeout(5000) 
                });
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
        }

        log.info(`[MCP Manager] Routing tool call '${toolName}' to proxy server '${toolInfo.serverName}' (${serverId})...`);

        const constants = projectConstantsHandler.getConstantsSync();
        const timeoutMs = constants.mcp?.toolCallTimeoutMs || 30000;

        try {
            const res = await fetch(`${this.proxyUrl}/mcp?server=${serverId}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...getAuthHeaders()
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: Date.now(),
                    method: 'tools/call',
                    params: {
                        name: toolName,
                        arguments: args
                    }
                }),
                signal: AbortSignal.timeout(timeoutMs)
            });

            if (!res.ok) {
                throw new Error(`Proxy call failed with status ${res.status}`);
            }

            const data = await res.json();
            if (data.error) {
                throw new Error(data.error.message || JSON.stringify(data.error));
            }

            if (toolName === "update_user_notebook" && typeof this.onNotebookReload === 'function') {
                try {
                    await this.onNotebookReload();
                    log.info(`[MCP Manager] Hot-reloaded 'notebook' state successfully.`);
                } catch (reloadErr) {
                    log.alert(`[MCP Manager] Failed to reload 'notebook' state:`, reloadErr.message);
                }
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