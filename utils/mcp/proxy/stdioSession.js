const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { NPX, UVX, isWindows } = require('./binResolver.js');
const { debugLog } = require('./proxyLogger.js');
const { ROOT_DIR } = require('../../config/pythonConfig.js');

function resolveMcpCacheEnv() {
  const root = ROOT_DIR || path.resolve(__dirname, '../../../..');
  const cacheBase = path.join(root, 'data', 'mcpCache');
  const uvCacheDir = path.join(cacheBase, 'uv', 'cache');
  const uvToolDir = path.join(cacheBase, 'uv', 'tools');
  const uvBinDir = path.join(cacheBase, 'uv', 'bin');
  const uvPythonDir = path.join(cacheBase, 'uv', 'python');
  const npmCacheDir = path.join(cacheBase, 'npm');

  try {
    fs.mkdirSync(uvCacheDir, { recursive: true });
    fs.mkdirSync(uvToolDir, { recursive: true });
    fs.mkdirSync(uvBinDir, { recursive: true });
    fs.mkdirSync(uvPythonDir, { recursive: true });
    fs.mkdirSync(npmCacheDir, { recursive: true });
  } catch (err) {
    debugLog('[Proxy] Warning: Unable to verify MCP cache folders:', err.message);
  }

  return {
    UV_CACHE_DIR: uvCacheDir,
    UV_TOOL_DIR: uvToolDir,
    UV_TOOL_BIN_DIR: uvBinDir,
    UV_PYTHON_INSTALL_DIR: uvPythonDir,
    npm_config_cache: npmCacheDir,
    NPM_CONFIG_CACHE: npmCacheDir
  };
}

function spawnStdioServer(srvConfig, serverSessions) {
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
  const mcpCacheEnv = resolveMcpCacheEnv();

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
    env: { 
      ...process.env, 
      ...mcpCacheEnv, 
      ...env 
    },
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

module.exports = {
  spawnStdioServer
};