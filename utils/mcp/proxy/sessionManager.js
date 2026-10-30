const projectConstantsHandler = require('../../config/projectConstantsHandler.js');
const mcpInternalTools = require('../internal/index.js');
const { spawnStdioServer } = require('./stdioSession.js');
const { createHttpSession } = require('./httpSession.js');

const constants = projectConstantsHandler.getConstantsSync();
const MCP_PROTOCOL_VERSION = constants.mcp?.protocolVersion || '2024-11-05';

const serverSessions = new Map();
let initialLoadComplete = false;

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

async function startAllServers(config) {
  if (!config.servers?.length) {
    console.log('[Proxy] No mcp servers configured inside config.json');
    initialLoadComplete = true;
    return;
  }

  for (const srv of config.servers) {
    if (srv.enabled === false) continue;
    try {
      if (srv.transport === 'http' || srv.url) {
        createHttpSession(srv, serverSessions);
      } else {
        spawnStdioServer(srv, serverSessions);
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

module.exports = {
  serverSessions,
  isInitialLoadComplete: () => initialLoadComplete,
  setInitialLoadComplete: (val) => { initialLoadComplete = val; },
  initializeServer,
  loadTools,
  startAllServers
};