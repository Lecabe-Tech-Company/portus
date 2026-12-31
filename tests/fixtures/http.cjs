const http = require('node:http');
const { once } = require('node:events');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { fakeMcp } = require('./mcp.cjs');

// requiredToken: com ele, qualquer chamada sem esse valor em x-fixture-token recebe 401, para provar que a credencial configurada chegou.
async function startFixture({ requiredToken } = {}) {
  const hits = [];
  let mcpCalls = 0;
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/mcp') {
        if (req.method !== 'POST') { res.writeHead(405).end(); return; }
        const mcp = fakeMcp(() => { mcpCalls++; });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => { void mcp.close().catch(() => {}); });
        await mcp.connect(transport);
        await transport.handleRequest(req, res);
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? JSON.parse(text) : null;
      hits.push({ method: req.method, pathname: url.pathname, query: [...url.searchParams], body,
        protectedHeader: req.headers['x-fixture-token'], extraHeader: req.headers['x-extra'] });
      if (requiredToken !== undefined && req.headers['x-fixture-token'] !== requiredToken) { res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"credencial ausente"}'); return; }
      if (url.pathname === '/redirect') { res.writeHead(302, { location: '/echo' }).end(); return; }
      if (url.pathname === '/delay') await new Promise(resolve => setTimeout(resolve, 50));
      const status = url.pathname === '/error400' ? 400 : url.pathname === '/error503' ? 503 : 200;
      // Áudio em Base64, perto do limite de 2 MiB, como nas APIs de texto para fala.
      if (url.pathname === '/audio') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ audio: { mime_type: 'audio/wav', data: AUDIO } })); return; }
      res.writeHead(status, { 'content-type': 'application/json' });
      // Nunca refletir token por padrão; echo explícito é fixture de segurança futura.
      res.end(JSON.stringify({ method: req.method, path: url.pathname, body,
        ...(url.pathname === '/header-echo' ? { token: req.headers['x-fixture-token'] } : {}) }));
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { origin: 'http://127.0.0.1:' + server.address().port, hits,
    get mcpCalls() { return mcpCalls; },
    async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
}
const AUDIO = Buffer.alloc(1_500_000, 7).toString('base64');
module.exports = { startFixture, AUDIO };
