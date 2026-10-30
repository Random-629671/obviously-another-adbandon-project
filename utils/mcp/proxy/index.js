const { initDebugLog } = require('./proxyLogger.js');
const { getProxyPort, loadConfig } = require('./configLoader.js');
const { serverSessions, startAllServers } = require('./sessionManager.js');
const { killProcess } = require('./killTree.js');
const { createHttpApiServer } = require('./httpApi.js');

initDebugLog();

const PORT = getProxyPort();
const config = loadConfig();
const server = createHttpApiServer(PORT);

server.listen(PORT, async () => {
  console.log(`[Proxy] MCP Proxy Server listening on port ${PORT}`);
  if (process.env.UV_CACHE_DIR || process.env.npm_config_cache) {
    console.log(`[Proxy] MCP Cache active at: ${process.env.UV_CACHE_DIR || process.env.npm_config_cache}`);
  }
  await startAllServers(config);
});

function shutdown(signal) {
  console.log(`\n[Proxy] Received ${signal}. Shutting down...`);
  for (const session of serverSessions.values()) {
    try { killProcess(session.proc); } catch {}
  }
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGHUP', () => shutdown('SIGHUP'));

module.exports = {
  server,
  PORT
};