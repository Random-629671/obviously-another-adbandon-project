const { debugLog } = require('./proxyLogger.js');

function createHttpSession(srvConfig, serverSessions) {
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
    }, 15000);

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

module.exports = {
  createHttpSession
};