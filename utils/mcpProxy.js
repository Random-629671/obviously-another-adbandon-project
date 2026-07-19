/**
 * utils/mcpProxy.js — MCP Proxy Server
 *
 * Bridges HTTP/WebSocket clients to multiple MCP servers.
 * Handles STDIO servers (spawned processes) and HTTP servers.
 * Automatically adapts Project's config.json mcpServers.
 *
 * [REFACTORING C] Extracted internal tools into utils/mcpInternalTools.js
 * [CONSTANT EXTERNALIZATION H] Dynamic loading from projectConstants.json
 */

const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, exec, execSync } = require('child_process');
const projectConstantsHandler = require('./projectConstantsHandler');
const mcpInternalTools = require('./mcpInternalTools');

// Nạp hằng số dự án [H]
const constants = projectConstantsHandler.getConstantsSync();

let PORT = constants.mcp?.defaultProxyPort || 3001;
const CONFIG_FILE = path.join(__dirname, '../config.json');

try {
  if (fs.existsSync(CONFIG_FILE)) {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (raw.mcp_proxy_port) {
      PORT = parseInt(raw.mcp_proxy_port);
    }
  }
} catch (e) {}

// ─── Debug Logging ─────────────────────────────────────────────────────────────
const LOG_DIR = path.join(__dirname, '../data/logs');
try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}
const DEBUG_LOG_FILE = path.join(LOG_DIR, `mcp_proxy_debug.log`);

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

// Clear debug log on startup
fs.writeFile(DEBUG_LOG_FILE, `=== MCP Proxy Debug Log Started ${new Date().toISOString()} ===\n`, () => {});

// ─── Config Adaptation ───────────────────────────────────────────────────────
function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const content = fs.readFileSync(CONFIG_FILE, 'utf8');
      const rootConfig = JSON.parse(content);
      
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

const config = loadConfig();
let isWindows = false;

// ─── Find path binaries ─────────────────────────────────────────────────────
function findNpx() {
  isWindows = os.platform() === 'win32';
  const npxName = isWindows ? 'npx.cmd' : 'npx';

  const pathEnv = (process.env.PATH || process.env.Path || '');
  for (const dir of pathEnv.split(isWindows ? ';' : ':')) {
    const p = path.join(dir.trim(), npxName);
    if (fs.existsSync(p)) return p;
  }
  return npxName;
}

const NPX = findNpx();

function findUvx() {
  const uvxName = isWindows ? 'uvx.exe' : 'uvx';
  const pathEnv = (process.env.PATH || process.env.Path || '');
  for (const dir of pathEnv.split(isWindows ? ';' : ':')) {
    const p = path.join(dir.trim(), uvxName);
    if (fs.existsSync(p)) return p;
  }
  return uvxName;
}

const UVX = findUvx();

// ─── State ──────────────────────────────────────────────────────────────────
const serverSessions = new Map();
const MCP_PROTOCOL_VERSION = constants.mcp?.protocolVersion || '2024-11-05';
let initialLoadComplete = false;

// ─── Windows Tree-kill Process Utility ───────────────────────────────────────
function killProcess(proc) {
  if (!proc || proc.pid === undefined) return;
  const pid = proc.pid;
  if (os.platform() === 'win32') {
    try {
      execSync(`taskkill /F /T /PID ${pid}`);
    } catch (err) {
      try { proc.kill(); } catch (e) {}
    }
  } else {
    try { proc.kill('SIGTERM'); } catch (e) {}
  }
}

// ─── STDIO Session ───────────────────────────────────────────────────────────
function spawnStdioServer(srvConfig) {
  const { id, name, command, args = [], env = {} } = srvConfig;
  let cmd, resolvedArgs;

  if (!command || command === 'npx') {
    cmd = NPX;
    resolvedArgs = args;
  } else if (command === 'uvx') {
    cmd = UVX;
    resolvedArgs = args;
  } else {
    cmd = command;
    resolvedArgs = args;
  }

  const spawnCmd = isWindows && (cmd.includes(' ') || path.isAbsolute(cmd)) ? `"${cmd}"` : cmd;

  console.log(`[Proxy] Spawning: ${name}`);
  console.log(`[Proxy]   ${spawnCmd} ${resolvedArgs.join(' ')}`);

  let buffer = '';
  let alive = true;
  let initialized = false;
  let serverInfo = null;
  let tools = [];
  const pending = new Map();
  let reqId = 1;

  const proc = spawn(spawnCmd, resolvedArgs, {
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: isWindows,
    windowsHide: true,
    env: { ...process.env, ...env },
  });

  proc.stdout.on('data', (data) => {
    buffer += data.toString();
    processLines();
  });

  proc.stderr.on('data', (data) => {
    const text = data.toString().trim();
    if (text && !text.match(/^(npm |Installing |added |found |http |GET |POST |warn |notice |Need to)/)) {
      console.log(`[${name} Error]`, text.substring(0, 200));
    }
  });

  proc.on('error', (err) => {
    alive = false;
    console.error(`[Proxy] Process spawn error on '${name}': ${err.message}`);
    serverSessions.delete(id);
  });

  proc.on('exit', (code) => {
    alive = false;
    console.log(`[Proxy] ${name} exited (code ${code})`);
    serverSessions.delete(id);
  });

  function processLines() {
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      try {
        const msg = JSON.parse(t);
        if (msg.id !== undefined && pending.has(msg.id)) {
          clearTimeout(pending.get(msg.id).timeout);
          pending.get(msg.id).resolve(msg);
          pending.delete(msg.id);
        }
      } catch {}
    }
  }

  function sendRequest(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!alive) { reject(new Error(`Process ${name} is dead`)); return; }

      const rid = reqId++;
      const payload = { jsonrpc: '2.0', id: rid, method, params };

      debugLog(`[${name}] STDIO Sending:`, JSON.stringify(payload));

      const timeout = setTimeout(() => {
        if (pending.has(rid)) {
          pending.delete(rid);
          reject(new Error(`Timeout (15s) for ${method}`));
        }
      }, 15000);

      pending.set(rid, { resolve, timeout });
      try {
        proc.stdin.write(JSON.stringify(payload) + '\n');
      } catch (e) {
        clearTimeout(timeout);
        pending.delete(rid);
        reject(new Error(`Write failed: ${e.message}`));
      }
    });
  }

  function sendNotification(method, params = {}) {
    if (!alive) return Promise.resolve();
    return new Promise((resolve) => {
      try {
        proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
        resolve();
      } catch (e) {
        resolve();
      }
    });
  }

  const session = {
    id,
    name,
    sendRequest,
    sendNotification,
    get initialized() { return initialized; },
    set initialized(v) { initialized = v; },
    get serverInfo() { return serverInfo; },
    set serverInfo(v) { serverInfo = v; },
    get tools() { return tools; },
    set tools(v) { tools = v; },
    get alive() { 
      if (proc && proc.pid !== undefined) {
        try {
          process.kill(proc.pid, 0);
          return alive;
        } catch (e) {
          return false;
        }
      }
      return alive; 
    },
    proc,
  };

  serverSessions.set(id, session);
  return session;
}

// ─── HTTP Session ────────────────────────────────────────────────────────────
function createHttpSession(srvConfig) {
  const { id, name, url } = srvConfig;
  console.log(`[Proxy] HTTP server: ${name} (${id}) → ${url}`);

  let sessionId = null;
  let initialized = false;
  let serverInfo = null;
  let tools = [];

  async function sendRequest(method, params = {}) {
    const body = JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params });

    debugLog(`[${name}] HTTP Sending:`, body);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, 15000); // Đặt cấu hình ngắt luồng 15 giây chuẩn chống treo vô hạn

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json, text/event-stream',
          ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
        },
        body,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const sid = res.headers.get('mcp-session-id');
      if (sid) sessionId = sid;

      const ct = res.headers.get('content-type') || '';

      if (ct.includes('text/event-stream')) {
        return await handleSSE(res);
      }

      const text = await res.text();
      debugLog(`[${name}] HTTP Response:`, text.substring(0, 500));

      try {
        return JSON.parse(text);
      } catch {
        return { jsonrpc: '2.0', error: { message: `Non-JSON response: ${text.substring(0, 100)}` } };
      }
    } catch (e) {
      clearTimeout(timeoutId);
      return { jsonrpc: '2.0', error: { message: `HTTP Request Failed or Timed Out: ${e.message}` } };
    }
  }

  async function handleSSE(res) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.id !== undefined) {
                result = data;
              }
            } catch {}
          }
        }
      }
    } catch (e) {}

    return result || { jsonrpc: '2.0', error: { message: 'SSE parse error' } };
  }

  function sendNotification(method, params = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params }),
      signal: controller.signal
    }).then(() => {
      clearTimeout(timeoutId);
    }).catch(() => {
      clearTimeout(timeoutId);
    });
  }

  const session = {
    id,
    name,
    sendRequest,
    sendNotification,
    get initialized() { return initialized; },
    set initialized(v) { initialized = v; },
    get serverInfo() { return serverInfo; },
    set serverInfo(v) { serverInfo = v; },
    get tools() { return tools; },
    set tools(v) { tools = v; },
    get alive() { return true; },
  };

  serverSessions.set(id, session);
  return session;
}

// ─── Initialize & Load Tools ────────────────────────────────────────────────
async function initializeServer(session) {
  if (session.initialized) return true;

  console.log(`[Proxy] Initializing ${session.name}...`);
  try {
    const res = await session.sendRequest('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      clientInfo: { name: 'mcp-proxy', version: '3.2.0' },
    });

    if (res?.error) {
      console.error(`[Proxy] Initialize error: ${res.error.message}`);
      return false;
    }

    if (res?.result?.serverInfo) {
      session.serverInfo = res.result.serverInfo;
    }

    await session.sendNotification('notifications/initialized');
    session.initialized = true;
    console.log(`[Proxy] ${session.name} initialized successfully.`);
    return true;
  } catch (e) {
    console.error(`[Proxy] Failed to initialize ${session.name}: ${e.message}`);
    return false;
  }
}

async function loadTools(session) {
  if (!session.initialized) {
    const ok = await initializeServer(session);
    if (!ok) return [];
  }

  try {
    let cursor = undefined;
    let allTools = [];

    do {
      const res = await session.sendRequest('tools/list', cursor ? { cursor } : {});
      if (res?.error) {
        console.error(`[Proxy] tools/list error: ${res.error.message}`);
        break;
      }

      const batch = res?.result?.tools || [];
      allTools.push(...batch);
      cursor = res?.result?.nextCursor;
    } while (cursor);

    session.tools = allTools;
    console.log(`[Proxy] Registered ${allTools.length} tools for '${session.name}'`);
    return allTools;
  } catch (e) {
    console.error(`[Proxy] Load tools failed for ${session.name}: ${e.message}`);
    return [];
  }
}

// ─── Start All Servers ───────────────────────────────────────────────────────
async function startAllServers() {
  if (!config.servers?.length) {
    console.log('[Proxy] No mcp servers configured inside config.json');
    initialLoadComplete = true;
    return;
  }

  for (const srv of config.servers) {
    if (srv.enabled === false) continue;
    try {
      if (srv.transport === 'http' || srv.url) {
        createHttpSession(srv);
      } else {
        spawnStdioServer(srv);
      }
    } catch (e) {
      console.error(`[Proxy] Failed to create ${srv.name}: ${e.message}`);
    }
  }

  if (!serverSessions.size) {
    initialLoadComplete = true;
    return;
  }

  console.log(`[Proxy] Initializing all active servers in parallel...`);
  await Promise.all([...serverSessions.values()].map(async (session) => {
    const ok = await initializeServer(session);
    if (ok) {
      await loadTools(session);
    }
  }));

  initialLoadComplete = true;
  const total = [...serverSessions.values()].reduce((s, sess) => s + sess.tools.length, 0) + mcpInternalTools.toolDefinitions.length;
  console.log(`\n[Proxy] Ready — Loaded ${serverSessions.size} server(s), total ${total} tool(s).`);
}

// ─── HTTP Server ─────────────────────────────────────────────────────────────
const MIME = { 'Content-Type': 'application/json' };
const CORS = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

function json(res, data, status = 200, reqOrigin = '') {
  res.writeHead(status, {
    ...MIME,
    ...CORS,
    'Access-Control-Allow-Origin': reqOrigin || 'file://'
  });
  res.end(JSON.stringify(data, null, 2));
}

function jsonRpc(res, data, reqOrigin = '') {
  res.writeHead(200, {
    ...MIME,
    ...CORS,
    'Access-Control-Allow-Origin': reqOrigin || 'file://'
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const reqOrigin = req.headers.origin || '';
  const isLocalRequest = !reqOrigin || reqOrigin === 'null' || reqOrigin.startsWith('file://') || reqOrigin.startsWith('vscode-webview://');

  if (!isLocalRequest) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden: External access denied.');
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(200, {
      ...CORS,
      'Access-Control-Allow-Origin': reqOrigin || 'file://'
    });
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/') {
    json(res, {
      name: 'MCP Proxy Server',
      version: '3.2.0',
      status: initialLoadComplete ? "ready" : "initializing",
      servers: [...serverSessions.values()].map(s => ({
        id: s.id, name: s.name, alive: s.alive, tools: s.tools.length,
      })).concat([{ id: mcpInternalTools.INTERNAL_SERVER_ID, name: mcpInternalTools.INTERNAL_SERVER_NAME, alive: true, tools: mcpInternalTools.toolDefinitions.length }]),
    }, 200, reqOrigin);
    return;
  }

  if (url.pathname === '/tools') {
    const tools = [];
    for (const session of serverSessions.values()) {
      for (const tool of session.tools) {
        tools.push({ ...tool, serverName: session.name, serverId: session.id });
      }
    }
    
    // Nạp tự động các hằng số công cụ nội bộ [C]
    mcpInternalTools.toolDefinitions.forEach(tool => {
      tools.push(tool);
    });

    json(res, { 
      status: initialLoadComplete ? "ready" : "initializing",
      tools, 
      count: tools.length 
    }, 200, reqOrigin);
    return;
  }

  if (url.pathname === '/mcp' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', async () => {
      try {
        const req2 = JSON.parse(body || '{}');
        const method = req2.method;
        const params = req2.params;

        if (method === 'tools/list') {
          const allTools = [];
          for (const session of serverSessions.values()) {
            for (const tool of session.tools) {
              allTools.push({ ...tool, serverName: session.name, serverId: session.id });
            }
          }
          
          mcpInternalTools.toolDefinitions.forEach(tool => {
            allTools.push(tool);
          });

          jsonRpc(res, { jsonrpc: '2.0', id: req2.id, result: { tools: allTools } }, reqOrigin);
          return;
        }

        const serverId = url.searchParams.get('server');
        let session;
        if (serverId) {
          session = serverSessions.get(serverId);
        } else if (serverSessions.size === 1) {
          session = serverSessions.values().next().value;
        }

        if (method === 'tools/call') {
          debugLog('=== tools/call REQUEST ===');
          debugLog('  tool name:', params?.name);
          debugLog('  tool arguments:', JSON.stringify(params?.arguments, null, 2));

          // 1. CHẶN VÀ ĐIỀU PHỐI DỄ DÀNG SANG MODULE MCP INTERNAL TOOLS [C]
          if (mcpInternalTools.isInternalTool(params?.name)) {
            try {
              const result = await mcpInternalTools.handleToolCall(params.name, params.arguments);
              jsonRpc(res, { jsonrpc: '2.0', id: req2.id, result }, reqOrigin);
            } catch (e) {
              debugError(`  ${params.name} error:`, e.message);
              jsonRpc(res, { jsonrpc: '2.0', id: req2.id, error: { message: e.message } }, reqOrigin);
            }
            return;
          }

          // 2. Chuyển tiếp sang các mcp server phụ thuộc (STDIO / SSE)
          if (!session) {
            jsonRpc(res, { jsonrpc: '2.0', id: req2.id, error: { message: 'Server session not found' } }, reqOrigin);
            return;
          }

          if (!session.alive) {
            jsonRpc(res, { 
              jsonrpc: '2.0', 
              id: req2.id, 
              error: { message: `MCP Server '${session.name}' is offline or terminated. Cannot execute tool.` } 
            }, reqOrigin);
            return;
          }

          if (!session.initialized) {
            await initializeServer(session);
          }

          try {
            const result = await session.sendRequest(method, req2.params || {});
            jsonRpc(res, result, reqOrigin);
          } catch (e) {
            debugError('  tools/call error:', e.message);
            jsonRpc(res, { jsonrpc: '2.0', id: req2.id, error: { message: e.message } }, reqOrigin);
          }
          return;
        }

        if (!session) {
          jsonRpc(res, { jsonrpc: '2.0', id: req2.id, error: { message: 'Server session not found' } }, reqOrigin);
          return;
        }

        if (!session.initialized) {
          await initializeServer(session);
        }

        const result = await session.sendRequest(method, req2.params || {});
        jsonRpc(res, result, reqOrigin);

      } catch (e) {
        debugError('[Proxy] /mcp error:', e.message);
        jsonRpc(res, { jsonrpc: '2.0', error: { message: e.message } }, reqOrigin);
      }
    });
    return;
  }

  res.writeHead(404, {
    ...CORS,
    'Access-Control-Allow-Origin': reqOrigin || 'file://'
  });
  res.end('Not found');
});

// Start listening
server.listen(PORT, async () => {
  console.log(`[Proxy] MCP Proxy Server listening on port ${PORT}`);
  await startAllServers();
});

process.on('SIGINT', () => {
  console.log('\n[Proxy] Shutting down...');
  for (const session of serverSessions.values()) {
    try { killProcess(session.proc); } catch {}
  }
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  console.log('\n[Proxy] Terminating...');
  for (const session of serverSessions.values()) {
    try { killProcess(session.proc); } catch {}
  }
  server.close(() => process.exit(0));
});

process.on('SIGHUP', () => {
  for (const session of serverSessions.values()) {
    try { killProcess(session.proc); } catch {}
  }
  process.exit(0);
});