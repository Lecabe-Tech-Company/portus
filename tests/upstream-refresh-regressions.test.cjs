const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { after, test } = require('node:test');
const { buildStdioSpec } = require('../packages/core/dist/templates');

const disposable = process.env.NODE_ENV === 'test'
  && process.env.PLUGWAY_TEST_DISPOSABLE === '1'
  && process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';
const integration = { skip: !disposable && 'Requer Postgres descartável do baseline' };
const fiveMinutes = 5 * 60_000;
let core;

async function installationFixture(t) {
  process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  core ??= require('../packages/core/dist');
  const { InstallationsService } = require('../apps/api/dist/installations/installations.service');
  const { prisma } = core;
  const owner = await prisma.user.create({ data: {
    email: `refresh-${randomUUID()}@example.test`, name: 'Operadora de conectores', passwordHash: 'fixture-not-a-password',
  } });
  const templates = [];
  t.after(async () => {
    const rows = await prisma.installation.findMany({ where: { userId: owner.id }, select: { id: true } });
    await Promise.all(rows.map(({ id }) => core.remotePool.drop(id)));
    await prisma.user.delete({ where: { id: owner.id } });
    await prisma.template.deleteMany({ where: { id: { in: templates } } });
  });
  const installations = new InstallationsService();
  return {
    owner, installations,
    async template(data) {
      const row = await prisma.template.create({ data: { authorId: owner.id, visibility: 'private', status: 'approved', configSchema: [], ...data } });
      templates.push(row.id);
      return row;
    },
    seed: (data, config = { values: {} }) => prisma.installation.create({ data: { userId: owner.id, config: core.encryptJson(config), ...data } }),
    detail: (id) => installations.get(owner, id),
  };
}

after(async () => core?.prisma.$disconnect());

async function listen(t, handle) {
  const server = createServer((req, res) => handle(req, res).catch((error) => res.destroy(error)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function body(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return JSON.parse(text);
}

function json(res, status, value, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value));
}

function oauthMetadata(origin) {
  return { issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`,
    response_types_supported: ['code'], code_challenge_methods_supported: ['S256'] };
}

const slidesTool = { name: 'get_presentation', title: 'Google Slides: Read Presentation',
  inputSchema: { type: 'object', properties: { presentation_id: { type: 'string' } }, required: ['presentation_id'] } };

function initialize(res, request) {
  json(res, 200, { jsonrpc: '2.0', id: request.id, result: {
    protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'slides-mcp', version: '1.0.0' },
  } });
}

function captureWarnings(t) {
  const warnings = [];
  t.mock.method(console, 'warn', (line) => { warnings.push(line); });
  return warnings;
}

test('PORT-10: o npx recebe a opção de confirmação uma vez, sem remover argumentos do MCP', (t) => {
  const node = { runtime: 'node', packageRef: '@modelcontextprotocol/server-filesystem@2025.8.21', command: null, configSchema: [] };
  const fixedArgs = ['/workspace/docs', '--', '-y'];
  for (const launcherFlag of ['-y', '--yes']) {
    const spec = buildStdioSpec({ ...node, args: [launcherFlag, ...fixedArgs] }, { values: {} });
    t.diagnostic(`${launcherFlag}: ${spec.command} ${spec.args.join(' ')}`);
    assert.deepEqual(spec.args, ['-y', node.packageRef, ...fixedArgs]);
  }
  const python = { runtime: 'python', packageRef: 'mcp-server-fetch==2025.4.7', command: null, configSchema: [], args: ['-y'] };
  assert.deepEqual(buildStdioSpec(python, { values: {} }).args, ['--from', python.packageRef, 'mcp-server-fetch', '-y']);
});

test('PORT-10: instalações OAuth novas, remotas ou do catálogo, aguardam autorização antes da primeira atualização', integration, async (t) => {
  const f = await installationFixture(t);
  const url = `${await listen(t, async (_req, res) => { res.writeHead(401).end(); })}/mcp`;
  const template = await f.template({ slug: 'slides-oauth', name: 'Google Slides', transport: 'http', url, upstreamAuth: 'oauth' });
  const dispatched = [];
  t.mock.method(f.installations, 'refreshInBackground', (id) => { dispatched.push(id); });
  const remote = await f.installations.create(f.owner, { source: 'remote', name: 'Apresentações', slug: 'slides-remoto',
    url, transport: 'http', upstreamAuth: 'oauth', headers: [] });
  const catalog = await f.installations.create(f.owner, { source: 'template', templateId: template.id,
    name: 'Apresentações da equipe', slug: 'slides-catalogo', values: {} });
  const publicMcp = await f.installations.create(f.owner, { source: 'remote', name: 'Catálogo público', slug: 'catalogo-publico',
    url, transport: 'http', upstreamAuth: 'none', headers: [] });
  const states = { remote: (await f.detail(remote.id)).status, catalog: (await f.detail(catalog.id)).status };
  t.diagnostic(`Criação: remoto=${states.remote}, catálogo=${states.catalog}, ${dispatched.length} atualização em segundo plano.`);
  assert.deepEqual({ ...states, dispatched }, { remote: 'needs_auth', catalog: 'needs_auth', dispatched: [publicMcp.id] });
});

test('PORT-10: instalações antigas sem registro OAuth automático saem da varredura e pedem o app do usuário', integration, async (t) => {
  const f = await installationFixture(t);
  const requests = [];
  let origin;
  origin = await listen(t, async (req, res) => {
    requests.push(req.url);
    if (req.url === '/.well-known/oauth-authorization-server') return json(res, 200, oauthMetadata(origin));
    if (req.method === 'POST' && req.url === '/mcp') return json(res, 401, { error: 'invalid_token' }, { 'www-authenticate': 'Bearer' });
    res.writeHead(404).end();
  });
  const row = await f.seed({ name: 'Conector OAuth sem app', slug: 'oauth-sem-app', transport: 'http', url: `${origin}/mcp`, upstreamAuth: 'oauth' });
  await core.refreshToolCache(row.id, { scheduled: true });
  const first = await f.detail(row.id);
  const firstHits = requests.length;
  await core.refreshToolCache(row.id, { scheduled: true });
  t.diagnostic(`Instalação antiga: ${first.status}; ${first.lastError}; novos pedidos na varredura: ${requests.length - firstHits}.`);
  assert.match(first.lastError, /^OAUTH_CLIENT_REQUIRED:/);
  assert.deepEqual({ status: first.status, attempts: requests.filter((url) => url === '/mcp').length, extraHits: requests.length - firstHits },
    { status: 'needs_auth', attempts: 1, extraHits: 0 });
});

for (const [status, upstreamAuth] of [[401, 'headers'], [403, 'oauth']]) {
  test(`PORT-10: HTTP ${status} com tools no corpo não atualiza o cache, não registra o corpo e encerra a sessão`, integration, async (t) => {
    const f = await installationFixture(t);
    const warnings = captureWarnings(t);
    const methods = [];
    let allowed = false;
    const origin = await listen(t, async (req, res) => {
      if (req.method !== 'POST') return res.writeHead(405).end();
      const request = await body(req);
      methods.push(request.method);
      if (request.method === 'initialize') return initialize(res, request);
      if (request.method === 'tools/list') return json(res, allowed ? 200 : status, {
        jsonrpc: '2.0', id: request.id, result: { tools: [slidesTool] },
      });
      res.writeHead(202).end();
    });
    const { StreamableHTTPError } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const previousDenial = core.publicUpstreamErrorText(new StreamableHTTPError(status, ''));
    const row = await f.seed({ name: 'Google Slides', slug: 'google-slides', transport: 'http', url: `${origin}/mcp`,
      upstreamAuth, status: 'error', lastError: previousDenial, toolCache: { create: { tools: [{ name: 'get_slide', inputSchema: { type: 'object' } }] } } },
    upstreamAuth === 'headers' ? { values: {}, headers: [{ name: 'Authorization', value: 'Bearer expired-test-token' }] } : undefined);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    await core.refreshToolCache(row.id, { scheduled: true });
    const denied = await f.detail(row.id);
    t.mock.timers.tick(fiveMinutes);
    await core.refreshToolCache(row.id, { scheduled: true });
    const attemptsDuringCooldown = methods.filter((method) => method === 'tools/list').length;
    t.mock.timers.tick(2 * fiveMinutes);
    allowed = true;
    await core.refreshToolCache(row.id, { scheduled: true });
    const recovered = await f.detail(row.id);
    t.diagnostic(`${denied.lastError}; cache após recusa: ${denied.tools.map(({ name }) => name).join(', ')}; após recuperação: ${recovered.tools.map(({ name }) => name).join(', ')}.`);
    t.diagnostic(`Requisições MCP: ${methods.join(' → ')}.`);
    assert.match(denied.lastError, new RegExp(`^UPSTREAM_UNAUTHORIZED: .*\\(HTTP ${status}\\)$`));
    assert.deepEqual({ status: denied.status, cachedTools: denied.tools.map(({ name }) => name), attemptsDuringCooldown,
      statusLogged: warnings.some((line) => line.includes(`httpStatus=${status}`)),
      payloadLogged: warnings.some((line) => /jsonrpc|get_presentation|expired-test-token/.test(line)),
      sessions: methods.filter((method) => method === 'initialize').length,
      recovery: [recovered.status, recovered.tools.map(({ name }) => name)],
    }, { status: 'error', cachedTools: ['get_slide'], attemptsDuringCooldown: 1, statusLogged: true, payloadLogged: false,
      sessions: 2, recovery: ['ok', ['get_presentation']] });
  });
}

test('PORT-10: stderr do Pexels fica em uma linha e a atualização manual funciona durante a pausa', integration, async (t) => {
  const f = await installationFixture(t);
  const warnings = captureWarnings(t);
  const pexelsTool = { name: 'search_photos', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } };
  let launches = 0;
  const origin = await listen(t, async (req, res) => {
    if (req.url === '/stop') return res.writeHead(204).end();
    const rpc = await body(req);
    launches++;
    if (!rpc.spec.env.PEXELS_API_KEY) return json(res, 502, { error:
      'falha ao iniciar o MCP: MCP error -32000: Connection closed\r\nError: Pexels API key is required.\nSet it via environment variable:\n  PEXELS_API_KEY=your_key_here pexels-mcp' });
    return json(res, 200, { result: { tools: [pexelsTool] } });
  });
  const beforeRunner = { url: process.env.RUNNER_URL, secret: process.env.RUNNER_SHARED_SECRET };
  process.env.RUNNER_URL = origin;
  process.env.RUNNER_SHARED_SECRET = 'local-test-runner';
  t.after(() => {
    if (beforeRunner.url === undefined) delete process.env.RUNNER_URL;
    else process.env.RUNNER_URL = beforeRunner.url;
    if (beforeRunner.secret === undefined) delete process.env.RUNNER_SHARED_SECRET;
    else process.env.RUNNER_SHARED_SECRET = beforeRunner.secret;
  });
  const template = await f.template({ slug: 'pexels-mcp', name: 'Pexels', transport: 'stdio', runtime: 'node', packageRef: 'pexels-mcp@1.0.1',
    configSchema: [{ key: 'PEXELS_API_KEY', label: 'Chave do Pexels', name: 'PEXELS_API_KEY', target: 'env', secret: true }] });
  const row = await f.seed({ name: 'Pexels', slug: 'pexels', transport: 'stdio', templateId: template.id, sandboxUid: 20000 });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await core.refreshToolCache(row.id, { scheduled: true });
  t.mock.timers.tick(fiveMinutes);
  await core.refreshToolCache(row.id, { scheduled: true });
  const attempts = launches;
  await core.prisma.installation.update({ where: { id: row.id }, data: { config: core.encryptJson({ values: { PEXELS_API_KEY: 'pexels-fixture-key' } }) } });
  const recovered = await f.installations.refresh(f.owner, row.id);
  const resumed = await core.refreshToolCache(row.id, { scheduled: true });
  const lineCount = warnings.flatMap((line) => line.split(/\r?\n/)).length;
  t.diagnostic(`Pexels sem chave: ${attempts} chamada ao runner, ${lineCount} linha(s) de log; com chave: ${recovered.status}; retomada: ${resumed?.status}.`);
  assert.deepEqual({ attempts, lineCount, diagnosis: warnings.some((line) => line.includes('Error: Pexels API key is required.')),
    recovery: [recovered.status, recovered.tools.map(({ name }) => name), resumed?.status],
  }, { attempts: 1, lineCount: 1, diagnosis: true, recovery: ['ok', ['search_photos'], 'ok'] });
});

for (const [failure, title, loggedError] of [
  ['metadata', 'PORT-10: HTTP 503 nos metadados pausa os dois agendamentos sem revogar o token', /HTTP 503 trying to load OAuth metadata/],
  ['reset', 'PORT-10: ECONNRESET pausa os dois agendamentos sem revogar o token', /code=UPSTREAM_UNREACHABLE/],
  ['mcp-http', 'Revisão da correção: HTTP 503 no transporte permite retomar mesmo se o corpo mencionar registro OAuth', /code=UPSTREAM_UNAVAILABLE httpStatus=503/],
]) {
  test(title, integration, async (t) => {
    const renewFirst = failure === 'metadata';
    const f = await installationFixture(t);
    const warnings = captureWarnings(t);
    let origin;
    let down = true;
    let attempts = 0;
    let tokenRefreshes = 0;
    origin = await listen(t, async (req, res) => {
      if (req.url === '/.well-known/oauth-authorization-server') {
        attempts++;
        if (down) return res.writeHead(503, { 'content-type': 'text/plain' }).end('The deployment is currently unavailable\nDEPLOYMENT_PAUSED');
        return json(res, 200, oauthMetadata(origin));
      }
      if (req.url === '/token') {
        tokenRefreshes++;
        return json(res, 200, { access_token: 'new-access-token', token_type: 'Bearer', refresh_token: 'new-refresh-token', expires_in: 3600 });
      }
      if (req.url === '/mcp' && req.method === 'POST') {
        attempts++;
        if (down && failure === 'mcp-http') {
          return json(res, 503, { error: 'temporarily_unavailable', error_description: 'This server does not support dynamic client registration' });
        }
        if (down) return req.socket.resetAndDestroy();
        const request = await body(req);
        if (request.method === 'initialize') return initialize(res, request);
        if (request.method === 'tools/list') return json(res, 200, { jsonrpc: '2.0', id: request.id, result: { tools: [slidesTool] } });
        return res.writeHead(202).end();
      }
      res.writeHead(404).end();
    });
    const pin = { issuer: origin, authorizationEndpoint: `${origin}/authorize`, tokenEndpoint: `${origin}/token` };
    const row = await f.seed({ name: 'Pipedream', slug: 'pipedream', transport: 'http', url: `${origin}/mcp`, upstreamAuth: 'oauth', status: 'ok' },
      { values: {}, oauthClient: { clientId: 'pipedream-local-app', clientSecret: 'local-secret', pin } });
    await core.prisma.upstreamOAuthToken.create({ data: { installationId: row.id,
      expiresAt: new Date(Date.now() + 60_000), tokens: core.encryptJson({ access_token: 'access-token', token_type: 'Bearer', refresh_token: 'refresh-token' }) } });
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const proactive = () => core.refreshExpiringOAuthTokens(100, () => {});
    const tools = () => core.refreshToolCache(row.id, { scheduled: true });
    const run = renewFirst ? proactive : tools;
    const other = renewFirst ? tools : proactive;
    await run();
    const afterFirst = await f.detail(row.id);
    const initialAttempts = attempts;
    await other();
    t.mock.timers.tick(fiveMinutes);
    await run();
    await other();
    const attemptsDuringCooldown = attempts - initialAttempts;
    t.mock.timers.tick(2 * fiveMinutes);
    down = false;
    await proactive();
    await tools();
    const statusAfter = (await f.detail(row.id)).status;
    t.diagnostic(`${failure}: estado=${afterFirst.status}, diagnóstico=${afterFirst.lastError ?? 'nenhum'}, token mantido=${afterFirst.oauth.connected}, requisições durante a pausa=${attemptsDuringCooldown}; retomada=${statusAfter}, renovações=${tokenRefreshes}.`);
    assert.match(warnings[0] ?? '', loggedError);
    assert.deepEqual({ status: afterFirst.status, connected: afterFirst.oauth.connected, attemptsDuringCooldown, statusAfter, tokenRefreshes },
    { status: renewFirst ? 'ok' : 'error', connected: true, attemptsDuringCooldown: 0, statusAfter: 'ok', tokenRefreshes: 1 });
  });
}
