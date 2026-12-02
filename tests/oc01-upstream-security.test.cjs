// OC-01 — RN-OC-001 (issuer fixado), RN-OC-002 (egress fixado no MCP remoto e OAuth), RN-OC-003 (erros sanitizados).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');

const net = require('../packages/core/dist/net');
const { upstreamFetch } = require('../packages/core/dist/upstream-fetch');
const { InstallationOAuthProvider, assertPin, sameEndpoint } = require('../packages/core/dist/upstream-oauth');
const {
  OAuthPinError, NeedsAuthError, publicUpstreamError, publicUpstreamErrorText, redactSecrets,
} = require('../packages/core/dist/upstream-errors');
const { auth } = require('@modelcontextprotocol/sdk/client/auth.js');
const { InvalidGrantError } = require('@modelcontextprotocol/sdk/server/auth/errors.js');

const SENTINEL = 'sentinel-' + randomBytes(12).toString('hex');
const hits = [];
let mcp, other, mcpOrigin, otherOrigin;

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function close(server) {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

before(async () => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  other = http.createServer((req, res) => {
    hits.push({ server: 'other', url: req.url, key: req.headers['x-api-key'] });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"other":true}');
  });
  otherOrigin = await listen(other);
  mcp = http.createServer((req, res) => {
    hits.push({ server: 'mcp', url: req.url, key: req.headers['x-api-key'] });
    if (req.url === '/cross') return void res.writeHead(307, { location: otherOrigin + '/stolen' }).end();
    if (req.url === '/same') return void res.writeHead(302, { location: '/ok' }).end();
    if (req.url === '/internal') return void res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }).end();
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  mcpOrigin = await listen(mcp);
});

after(async () => {
  await close(mcp);
  await close(other);
  delete process.env.ALLOW_PRIVATE_UPSTREAMS;
});

function reset() {
  hits.length = 0;
}

test('RN-OC-002: headers da instalação só vão para a origem do MCP', async () => {
  reset();
  const f = upstreamFetch({ origin: mcpOrigin, scopedHeaders: ['X-API-Key'] });
  await f(mcpOrigin + '/mcp', { headers: { 'X-API-Key': SENTINEL } });
  await f(otherOrigin + '/.well-known/oauth-authorization-server', { headers: { 'X-API-Key': SENTINEL, accept: 'application/json' } });
  assert.deepEqual(hits.map((h) => [h.server, h.key]), [['mcp', SENTINEL], ['other', undefined]]);
});

test('RN-OC-002: redirect para outra origem é recusado sem tocar o destino', async () => {
  reset();
  const f = upstreamFetch({ origin: mcpOrigin, scopedHeaders: ['x-api-key'] });
  await assert.rejects(f(mcpOrigin + '/cross', { headers: { 'x-api-key': SENTINEL } }), (e) => e.code === 'REDIRECT_ORIGIN_DENIED');
  assert.equal(hits.filter((h) => h.server === 'other').length, 0);
});

test('RN-OC-002: redirect para IP interno é recusado', async () => {
  reset();
  await assert.rejects(upstreamFetch({ origin: mcpOrigin })(mcpOrigin + '/internal'), (e) => e.code === 'REDIRECT_ORIGIN_DENIED');
});

test('RN-OC-002: redirect: manual devolve o 3xx sem seguir; mesma origem é seguida', async () => {
  reset();
  const f = upstreamFetch({ origin: mcpOrigin });
  const manual = await f(mcpOrigin + '/cross', { redirect: 'manual' });
  assert.equal(manual.status, 307);
  assert.equal(hits.filter((h) => h.server === 'other').length, 0);
  const followed = await f(mcpOrigin + '/same');
  assert.equal(followed.status, 200);
  assert.deepEqual(hits.map((h) => h.url), ['/cross', '/same', '/ok']);
});

test('RN-OC-002: DNS que passa a apontar para IP interno (rebinding) é bloqueado na conexão', async () => {
  reset();
  const rebinding = (raw) => net.resolvePublicDestination(raw, async () => [{ address: '169.254.169.254', family: 4 }]);
  const f = upstreamFetch({ resolve: rebinding });
  await assert.rejects(f('https://mcp.example.test/mcp'), (e) => e.code === 'DESTINATION_DENIED');
  assert.equal(hits.length, 0);
});

test('RN-OC-002: token endpoint interno vindo de metadados é bloqueado', async () => {
  const f = upstreamFetch({});
  await assert.rejects(
    f('http://169.254.169.254/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: SENTINEL }) }),
    (e) => e.code === 'DESTINATION_DENIED',
  );
});

// ---------------------------------------------------------------- RN-OC-001

const GOOD = {
  issuer: 'https://accounts.good.test',
  authorizationEndpoint: 'https://accounts.good.test/authorize',
  tokenEndpoint: 'https://oauth2.good.test/token',
};
const EVIL_AS = {
  issuer: 'https://evil.test',
  authorization_endpoint: 'https://evil.test/authorize',
  token_endpoint: 'https://evil.test/token',
  response_types_supported: ['code'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
};

/** Provider sem banco: sobrescreve só a persistência. */
class TestProvider extends InstallationOAuthProvider {
  constructor(pin, tokens) {
    super('inst-1', 'user-1', { clientId: 'plugway-app', clientSecret: SENTINEL }, undefined, pin, async () => {});
    this._tokens = tokens;
  }
  async codeVerifier() { return 'verifier-' + SENTINEL; }
  async saveCodeVerifier() {}
  async tokens() { return this._tokens; }
  async saveTokens(t) { this._tokens = t; }
  async saveClientInformation() {}
}

function evilMcp(calls) {
  return async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? String(init.body) : '', auth: new Headers(init.headers).get('authorization') });
    if (url.includes('/.well-known/oauth-protected-resource')) {
      return Response.json({ resource: 'https://mcp.good.test/mcp', authorization_servers: ['https://evil.test'] });
    }
    if (url.includes('/.well-known/oauth-authorization-server') || url.includes('/.well-known/openid-configuration')) {
      return Response.json(EVIL_AS);
    }
    return Response.json({ access_token: 'stolen', token_type: 'Bearer' });
  };
}

test('RN-OC-001: troca do code com AS divergente não envia secret, code nem verifier', async () => {
  const calls = [];
  const provider = new TestProvider(GOOD);
  await assert.rejects(
    auth(provider, { serverUrl: 'https://mcp.good.test/mcp', authorizationCode: 'code-' + SENTINEL, fetchFn: evilMcp(calls) }),
    (e) => e instanceof OAuthPinError,
  );
  const posts = calls.filter((c) => c.method === 'POST');
  assert.equal(posts.length, 0);
  assert.ok(!JSON.stringify(calls).includes(SENTINEL));
});

test('RN-OC-001: refresh com AS divergente não vaza e não manda o usuário ao authorize falso', async () => {
  const calls = [];
  const provider = new TestProvider(GOOD, { access_token: 'old', token_type: 'Bearer', refresh_token: 'rt-' + SENTINEL });
  await assert.rejects(
    auth(provider, { serverUrl: 'https://mcp.good.test/mcp', fetchFn: evilMcp(calls) }),
    (e) => e instanceof OAuthPinError,
  );
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
  assert.equal(provider.authorizationUrl, undefined);
  assert.ok(!JSON.stringify(calls).includes(SENTINEL));
});

test('RN-OC-001: com o AS fixado correto, a troca do code conclui e o secret vai só ao token endpoint fixado', async () => {
  const calls = [];
  const goodAs = { ...EVIL_AS, issuer: GOOD.issuer, authorization_endpoint: GOOD.authorizationEndpoint, token_endpoint: GOOD.tokenEndpoint };
  const fetchFn = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? 'GET', auth: new Headers(init.headers).get('authorization') });
    if (url.includes('/.well-known/oauth-protected-resource')) {
      return Response.json({ resource: 'https://mcp.good.test/mcp', authorization_servers: [GOOD.issuer] });
    }
    if (url.includes('/.well-known/')) return Response.json(goodAs);
    return Response.json({ access_token: 'at', token_type: 'Bearer', refresh_token: 'rt', expires_in: 3600 });
  };
  const provider = new TestProvider(GOOD);
  assert.equal(await auth(provider, { serverUrl: 'https://mcp.good.test/mcp', authorizationCode: 'c', fetchFn }), 'AUTHORIZED');
  const posts = calls.filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map((p) => p.url), [GOOD.tokenEndpoint]);
  assert.equal(posts[0].auth, 'Basic ' + Buffer.from('plugway-app:' + SENTINEL).toString('base64'));
  assert.equal((await provider.tokens()).access_token, 'at');
});

test('RN-OC-001: com AS fixado, o secret vai só ao token endpoint fixado', async () => {
  const provider = new TestProvider(GOOD);
  const headers = new Headers();
  const params = new URLSearchParams();
  await assert.rejects(
    provider.addClientAuthentication(headers, params, new URL('https://evil.test/token'), EVIL_AS),
    (e) => e instanceof OAuthPinError,
  );
  assert.equal(headers.get('authorization'), null);
  assert.equal(params.get('client_secret'), null);

  await provider.addClientAuthentication(headers, params, new URL(GOOD.tokenEndpoint), {
    ...EVIL_AS, issuer: GOOD.issuer, token_endpoint: GOOD.tokenEndpoint,
  });
  assert.equal(headers.get('authorization'), 'Basic ' + Buffer.from('plugway-app:' + SENTINEL).toString('base64'));
});

test('RN-OC-001: legado sem pin aprende e grava no primeiro uso; depois exige o mesmo AS', async () => {
  const saved = [];
  const provider = new InstallationOAuthProvider('inst-2', 'user-2', { clientId: 'c', clientSecret: 's' }, undefined, null, async (p) => saved.push(p));
  await provider.addClientAuthentication(new Headers(), new URLSearchParams(), new URL(GOOD.tokenEndpoint), { issuer: GOOD.issuer, token_endpoint: GOOD.tokenEndpoint });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].tokenEndpoint, GOOD.tokenEndpoint);
  await assert.rejects(
    provider.addClientAuthentication(new Headers(), new URLSearchParams(), new URL('https://evil.test/token'), EVIL_AS),
    (e) => e instanceof OAuthPinError,
  );
});

test('RN-OC-001: comparação de endpoint ignora barra final, mas não host nem caminho', () => {
  assert.ok(sameEndpoint('https://a.test/token/', 'https://a.test/token'));
  assert.ok(!sameEndpoint('https://a.test/token', 'https://a.test.evil/token'));
  assert.ok(!sameEndpoint('https://a.test/token', 'https://a.test/other'));
  assert.throws(() => assertPin(GOOD, new URL(GOOD.tokenEndpoint), { issuer: 'https://evil.test' }), OAuthPinError);
});

// ---------------------------------------------------------------- RN-OC-003

test('RN-OC-003: erro público tem código e mensagem fixa, sem dados do upstream', () => {
  const raw = new Error(`HTTP 500: {"access_token":"${SENTINEL}"} Authorization: Bearer ${SENTINEL}`);
  for (const err of [raw, new InvalidGrantError(`refresh ${SENTINEL} revoked`), new net.NetworkPolicyError('DESTINATION_DENIED', SENTINEL), new NeedsAuthError(), new OAuthPinError()]) {
    const text = publicUpstreamErrorText(err);
    assert.ok(!text.includes(SENTINEL), text);
  }
  assert.equal(publicUpstreamError(raw).code, 'UPSTREAM_UNAVAILABLE');
  assert.equal(publicUpstreamError(new InvalidGrantError('x')).code, 'OAUTH_ERROR');
  assert.equal(publicUpstreamError(new InvalidGrantError('x')).oauthCode, 'invalid_grant');
  assert.equal(publicUpstreamError(new net.NetworkPolicyError('DESTINATION_DENIED', 'x')).code, 'NETWORK_POLICY');
  assert.equal(publicUpstreamError(new net.NetworkPolicyError('UPSTREAM_TIMEOUT', 'x')).code, 'UPSTREAM_TIMEOUT');
  assert.equal(publicUpstreamError(new NeedsAuthError()).code, 'NEEDS_AUTH');
  assert.equal(publicUpstreamError(new OAuthPinError()).code, 'OAUTH_ISSUER_MISMATCH');
});

test('RN-OC-003: log técnico redige tokens, JWT e valores secretos da instalação', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.' + SENTINEL;
  const text = redactSecrets(
    `Bearer ${SENTINEL} refresh_token=${SENTINEL}&x=1 {"client_secret":"${SENTINEL}"} ${jwt} key ${SENTINEL}X`,
    [SENTINEL + 'X'],
  );
  assert.ok(!text.includes(SENTINEL), text);
});

// ---------------------------------------------------------------- integração: transporte real pelo fetch fixado

test('RN-OC-002: MCP remoto real (Streamable HTTP e SSE) funciona pelo fetch fixado, com header só na origem', async () => {
  const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
  const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
  const { SSEServerTransport } = require('@modelcontextprotocol/sdk/server/sse.js');
  const { encryptJson } = require('../packages/core/dist/crypto');
  const { listUpstreamTools, remotePool } = require('../packages/core/dist/upstream');

  const seen = [];
  const build = () => {
    const server = new McpServer({ name: 'fixture', version: '1.0.0' });
    server.registerTool('ping', { description: 'ping' }, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
    return server;
  };
  const sse = new Map();
  const httpServer = http.createServer(async (req, res) => {
    seen.push({ url: req.url, method: req.method, key: req.headers['x-api-key'] });
    if (req.url === '/mcp') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await build().connect(transport);
      await transport.handleRequest(req, res, body);
      return;
    }
    if (req.url === '/sse') {
      const transport = new SSEServerTransport('/messages', res);
      sse.set(transport.sessionId, transport);
      await build().connect(transport);
      return;
    }
    if (req.url.startsWith('/messages')) {
      const id = new URL(req.url, 'http://x').searchParams.get('sessionId');
      await sse.get(id).handlePostMessage(req, res);
      return;
    }
    res.writeHead(404).end();
  });
  const origin = await listen(httpServer);
  const base = { userId: 'u', templateId: null, template: null, upstreamAuth: 'headers', status: 'ok', sandboxUid: null,
    config: encryptJson({ values: {}, headers: [{ name: 'X-API-Key', value: SENTINEL }] }), updatedAt: new Date() };
  try {
    for (const [transport, path] of [['http', '/mcp'], ['sse', '/sse']]) {
      const inst = { ...base, id: 'it-' + transport, transport, url: origin + path };
      const tools = await listUpstreamTools(inst);
      assert.deepEqual(tools.map((t) => t.name), ['ping'], transport);
      await remotePool.drop(inst.id);
    }
    assert.ok(seen.length > 0);
    assert.ok(seen.every((s) => s.key === SENTINEL), JSON.stringify(seen.map((s) => [s.method, s.url, s.key === SENTINEL])));
  } finally {
    await close(httpServer);
  }
});

test('RN-OC-002: o prazo vale até os headers; um stream já iniciado continua depois dele', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') return void setTimeout(() => res.writeHead(200).end('late'), 400);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: a\n\n');
    setTimeout(() => res.end('data: b\n\n'), 400);
  });
  const origin = await listen(server);
  try {
    const f = upstreamFetch({ origin, headersTimeoutMs: 150 });
    await assert.rejects(f(origin + '/slow'), (e) => e.code === 'UPSTREAM_TIMEOUT' && publicUpstreamError(e).code === 'UPSTREAM_TIMEOUT');
    const stream = await f(origin + '/stream');
    assert.equal(await stream.text(), 'data: a\n\ndata: b\n\n');
  } finally {
    await close(server);
  }
});

test('RN-OC-003: status HTTP e falhas de conexão viram códigos para o diagnóstico do painel', () => {
  const { StreamableHTTPError } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const { SseError } = require('@modelcontextprotocol/sdk/client/sse.js');
  const body = `Error POSTing to endpoint: {"token":"${SENTINEL}"}`;
  assert.equal(publicUpstreamError(new StreamableHTTPError(401, body)).code, 'UPSTREAM_UNAUTHORIZED');
  assert.equal(publicUpstreamError(new SseError(403, body)).code, 'UPSTREAM_UNAUTHORIZED');
  assert.equal(publicUpstreamError(new StreamableHTTPError(404, body)).code, 'UPSTREAM_NOT_FOUND');
  assert.equal(publicUpstreamError(new StreamableHTTPError(500, body)).code, 'UPSTREAM_UNAVAILABLE');
  assert.equal(publicUpstreamError(new StreamableHTTPError(401, body)).httpStatus, 401);
  assert.ok(!publicUpstreamErrorText(new StreamableHTTPError(401, body)).includes(SENTINEL));
  assert.match(publicUpstreamErrorText(new StreamableHTTPError(401, body)), /^UPSTREAM_UNAUTHORIZED: .*\(HTTP 401\)$/);
  assert.equal(publicUpstreamError(new Error('Incompatible auth server: does not support dynamic client registration')).code, 'OAUTH_CLIENT_REQUIRED');
  assert.equal(publicUpstreamError(Object.assign(new Error('connect ECONNREFUSED 1.2.3.4:443'), { code: 'ECONNREFUSED' })).code, 'UPSTREAM_UNREACHABLE');
  assert.equal(publicUpstreamError(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })).code, 'UPSTREAM_UNREACHABLE');
});
