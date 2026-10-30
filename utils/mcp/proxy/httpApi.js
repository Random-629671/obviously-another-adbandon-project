const http = require('http');
const mcpInternalTools = require('../internal/index.js');
const { debugLog, debugError } = require('./proxyLogger.js');
const { serverSessions, isInitialLoadComplete, initializeServer } = require('./sessionManager.js');

const AUTH_TOKEN = process.env.INTERNAL_AUTH_TOKEN || null;
const MIME = { 'Content-Type': 'application/json' };
const CORS = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Auth-Token, mcp-session-id',
};

function checkAuthentication(req) {
  if (!AUTH_TOKEN) return true;
  const authHeader = req.headers['authorization'] || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim() === AUTH_TOKEN;
  }
  const customHeader = req.headers['x-auth-token'];
  if (customHeader === AUTH_TOKEN) return true;
  return false;
}

function json(res, data, status = 200, reqOrigin = '') {
  res.writeHead(status, {
    ...MIME,
    ...CORS,
    'Access-Control-Allow-Origin': reqOrigin || '*'
  });
  res.end(JSON.stringify(data, null, 2));
}

function jsonRpc(res, data, reqOrigin = '') {
  res.writeHead(200, {
    ...MIME,
    ...CORS,
    'Access-Control-Allow-Origin': reqOrigin || '*'
  });
  res.end(JSON.stringify(data));
}

function createHttpApiServer(port) {
  const server = http.createServer(async (req, res) => {
    const reqOrigin = req.headers.origin || '';

    if (req.method === 'OPTIONS') {
      res.writeHead(200, {
        ...CORS,
        'Access-Control-Allow-Origin': reqOrigin || '*'
      });
      res.end();
      return;
    }

    if (!checkAuthentication(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json', ...CORS });
      res.end(JSON.stringify({ error: 'Unauthorized: Missing or invalid authentication token' }));
      return;
    }

    const url = new URL(req.url, `http://localhost:${port}`);

    if (url.pathname === '/') {
      json(res, {
        name: 'MCP Proxy Server',
        version: '3.2.0',
        status: isInitialLoadComplete() ? "ready" : "initializing",
        servers: [...serverSessions.values()].map(s => ({
          id: s.id, name: s.name, alive: s.alive, tools: s.tools.length,
        })).concat([{ id: mcpInternalTools.INTERNAL_SERVER_ID, name: mcpInternalTools.INTERNAL_SERVER_NAME, alive: true, tools: mcpInternalTools.toolDefinitions.length }]),
      }, 200, reqOrigin);
      return;
    }

    if ((url.pathname === '/config' || url.pathname === '/api/config') && (req.method === 'POST' || req.method === 'GET')) {
      if (req.method === 'GET') {
        json(res, {
          workspacePath: mcpInternalTools.getWorkspacePath(),
          toolCount: mcpInternalTools.toolDefinitions.length
        }, 200, reqOrigin);
        return;
      }

      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const newConfig = JSON.parse(body || '{}');
          mcpInternalTools.updateRuntimeConfig(newConfig);
          debugLog('[Proxy] Đã nhận và đồng bộ cấu hình runtime từ Main Process:', JSON.stringify(newConfig));
          
          json(res, {
            success: true,
            message: 'Runtime config synchronized successfully',
            workspacePath: mcpInternalTools.getWorkspacePath(),
            internalToolCount: mcpInternalTools.toolDefinitions.length
          }, 200, reqOrigin);
        } catch (err) {
          debugError('[Proxy] Lỗi phân tích cú pháp body /config:', err.message);
          json(res, { success: false, error: err.message }, 400, reqOrigin);
        }
      });
      return;
    }

    if (url.pathname === '/tools') {
      const tools = [];
      for (const session of serverSessions.values()) {
        for (const tool of session.tools) {
          tools.push({ ...tool, serverName: session.name, serverId: session.id });
        }
      }
      
      mcpInternalTools.toolDefinitions.forEach(tool => {
        tools.push(tool);
      });

      json(res, { 
        status: isInitialLoadComplete() ? "ready" : "initializing",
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
      'Access-Control-Allow-Origin': reqOrigin || '*'
    });
    res.end('Not found');
  });

  return server;
}

module.exports = {
  createHttpApiServer
};