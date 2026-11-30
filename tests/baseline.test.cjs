const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const path = require('node:path');

// Guard before loading Prisma, app or SDK: no .env and no production destinations.
assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1', 'Use the isolated baseline harness');
assert.equal(process.env.DATABASE_URL, 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test');
assert.equal(process.env.REDIS_URL, 'redis://127.0.0.1:56379');
assert.equal(process.env.NODE_ENV, 'test');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.SEMANTIC_SEARCH = 'off';
process.env.ALLOW_PRIVATE_UPSTREAMS = '1'; // test process only; fixture allowlist below
const allowedOrigins = new Set();
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!allowedOrigins.has(url.origin)) throw new Error('Baseline: HTTP outside fixture denied');
  return realFetch(input, { ...init, redirect: init?.redirect ?? 'error' });
};

require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory, APP_GUARD } = require('@nestjs/core');
const cookieParser = require('cookie-parser');
const { Redis } = require('ioredis');
const core = require('../packages/core/dist');
const { RestEndpointsController } = require('../apps/api/dist/rest-endpoints/rest-endpoints.controller');
const { RestEndpointsService } = require('../apps/api/dist/rest-endpoints/rest-endpoints.service');
const { SessionGuard } = require('../apps/api/dist/common/session');
const { csrfGuard } = require('../apps/api/dist/common/csrf');
const { buildHubServer } = require('../apps/mcp/dist/hub');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { startFixture } = require('./fixtures/http.cjs');

class BaselineModule {}
Module({ controllers: [RestEndpointsController], providers: [
  RestEndpointsService, { provide: APP_GUARD, useClass: SessionGuard },
] })(BaselineModule);
const { prisma } = core;
const run = randomUUID();
const sentinel = 'synthetic-' + run;
const users = [];
const clients = [];
let fixture, app, apiOrigin, redis, owner, outsider, ownerCookie, outsiderCookie, builtin, remote, grant, emptyGrant, hub;
const inputSchema = { type: 'object', required: ['name'], properties: { name: { type: 'string' } }, additionalProperties: false };
function endpoint(overrides = {}) {
  return { slug: 'baseline', method: 'GET', enabled: true, url: fixture.origin + '/echo',
    headers: core.encryptEndpointHeaders([]), urlParams: [], inputSchema: null, timeoutMs: 5000, ...overrides };
}
function body(result) { return JSON.parse(result.content[0].text); }
async function newUser(label) {
  const user = await prisma.user.create({ data: { email: run + '-' + label + '@example.test', name: label, passwordHash: 'fixture-not-a-password' } });
  users.push(user.id);
  const token = randomUUID();
  await prisma.session.create({ data: { userId: user.id, tokenHash: core.sha256(token), expiresAt: new Date(Date.now() + 600000), mfaPassed: true } });
  return [user, 'plugway_session=' + token];
}
async function api(method, route = '', data, cookie = ownerCookie, csrf = true) {
  return fetch(apiOrigin + '/api/rest-endpoints' + route, {
    method, headers: { ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-requested-with': 'plugway' } : {}), 'content-type': 'application/json' },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}
async function createRest(slug, overrides = {}, cookie = ownerCookie) {
  const r = await api('POST', '', { slug, name: slug, url: fixture.origin + '/echo', ...overrides }, cookie);
  assert.equal(r.status, 201);
  return r.json();
}
async function makeHub(g) {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const server = buildHubServer({ userId: g.userId, grantId: g.id });
  const client = new Client({ name: 'baseline', version: '1.0.0' });
  clients.push({ client, server });
  await server.connect(st);
  await client.connect(ct);
  return client;
}
function call(client, mcp, tool, args = {}) {
  return client.callTool({ name: 'call_mcp_tool', arguments: { mcp, tool, arguments: args } });
}

before(async () => {
  fixture = await startFixture();
  allowedOrigins.add(fixture.origin);
  redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true });
  await redis.connect();
  assert.equal(await redis.ping(), 'PONG');
  [owner, ownerCookie] = await newUser('owner');
  [outsider, outsiderCookie] = await newUser('outsider');
  app = await NestFactory.create(BaselineModule, { logger: false, abortOnError: false });
  app.use(cookieParser());
  app.use(csrfGuard);
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  apiOrigin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  allowedOrigins.add(apiOrigin);
  builtin = await prisma.installation.create({ data: { userId: owner.id, slug: 'plugway-rest', name: 'REST', transport: 'builtin', status: 'ok', config: core.encryptJson({ values: {} }) } });
  remote = await prisma.installation.create({ data: { userId: owner.id, slug: 'fake-remote', name: 'Remote', transport: 'http', url: fixture.origin + '/mcp', status: 'ok', config: core.encryptJson({ values: {} }) } });
  await core.refreshToolCache(builtin.id);
  const refreshed = await core.refreshToolCache(remote.id);
  assert.equal(refreshed.status, 'ok', refreshed.lastError ?? 'remote fixture cache');
  async function newGrant(installations) {
    const token = core.newAccessToken();
    return prisma.accessGrant.create({ data: { userId: owner.id, type: 'token', name: 'baseline', tokenHash: token.hash, tokenPrefix: token.display,
      installations: { create: installations.map(installationId => ({ installationId })) } } });
  }
  grant = await newGrant([builtin.id, remote.id]);
  emptyGrant = await newGrant([]);
  hub = await makeHub(grant);
});
after(async () => {
  for (const {client, server} of clients) {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
  if (remote) await core.remotePool.drop(remote.id);
  if (app) await app.close();
  if (fixture) await fixture.close();
  if (redis) redis.disconnect();
  if (users.length) {
    await prisma.callLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
  await prisma.$disconnect();
  globalThis.fetch = realFetch;
});

test('B01/T01 GET path encoded and query mapped', async () => {
  const mappings = core.parseUrlParams([{ name: 'id', in: 'path' }, { name: 'page', in: 'query', type: 'integer' }]);
  const result = await core.executeRestEndpoint(endpoint({ url: fixture.origin + '/items/{id}', urlParams: mappings }), { pathParams: { id: 'a/b' }, query: { page: 2 } });
  assert.equal(result.status, 200);
  assert.equal(fixture.hits.at(-1).pathname, '/items/a%2Fb');
  assert.deepEqual(fixture.hits.at(-1).query, [['page', '2']]);
});
test('B02/T01 sourceKey/default/extras and GET body compatibility', async () => {
  const urlParams = core.parseUrlParams([{ name: 'page', in: 'query', sourceKey: 'pagina', type: 'integer', defaultValue: '3' }]);
  await core.executeRestEndpoint(endpoint({ urlParams }), { body: { pagina: 4, tag: ['a', 'b'] } });
  assert.deepEqual(fixture.hits.at(-1).query, [['page', '4'], ['tag', 'a'], ['tag', 'b']]);
  await core.executeRestEndpoint(endpoint({ urlParams }), {});
  assert.deepEqual(fixture.hits.at(-1).query, [['page', '3']]);
});
test('B03/T02 valid POST sends once', async () => {
  const count = fixture.hits.length;
  const result = await core.executeRestEndpoint(endpoint({ method: 'POST', inputSchema }), { body: { name: 'fixture' } });
  assert.equal(result.ok, true);
  assert.equal(fixture.hits.length, count + 1);
  assert.deepEqual(fixture.hits.at(-1).body, { name: 'fixture' });
});
test('B04/T02 invalid schema is rejected before I/O', async () => {
  const count = fixture.hits.length;
  await assert.rejects(core.executeRestEndpoint(endpoint({ method: 'POST', inputSchema }), { body: { name: 42 } }), core.RestValidationError);
  assert.equal(fixture.hits.length, count);
});
for (const [id, method] of [['B05', 'PUT'], ['B06', 'PATCH'], ['B07', 'DELETE']]) {
  test(id + '/T03 ' + method + ' sends expected method and body', async () => {
    const result = await core.executeRestEndpoint(endpoint({ method }), { body: { name: 'fixture' } });
    assert.equal(result.ok, true);
    assert.equal(fixture.hits.at(-1).method, method);
    assert.deepEqual(fixture.hits.at(-1).body, { name: 'fixture' });
  });
}
test('B08/T03 protected header case-insensitive and extra header', async () => {
  const headers = core.encryptEndpointHeaders([{ name: 'X-Fixture-Token', value: sentinel, secret: true }]);
  await core.executeRestEndpoint(endpoint({ headers }), { headers: { 'x-fixture-token': 'override', 'X-Extra': 'yes' } });
  assert.ok(fixture.hits.at(-1).protectedHeader === sentinel, 'protected header preserved');
  assert.equal(fixture.hits.at(-1).extraHeader, 'yes');
});
test('B09/T04 admin PATCH preserves masked header', async () => {
  const ep = await createRest('protected', { headers: [{ name: 'X-Fixture-Token', value: sentinel, secret: true }] });
  assert.equal(ep.headers[0].value, null);
  const r = await api('PATCH', '/' + ep.id, { headers: [{ name: 'x-fixture-token', value: '', secret: true }] });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).headers[0].value, null);
  const stored = await prisma.restEndpoint.findUniqueOrThrow({ where: { id: ep.id } });
  assert.ok(!stored.headers.includes(sentinel));
  assert.ok(core.decryptEndpointHeaders(stored.headers)[0].value === sentinel);
});
test('B10/T04 upstream 400 and 503 preserve status', async () => {
  for (const status of [400, 503]) {
    const result = await core.executeRestEndpoint(endpoint({ url: fixture.origin + '/error' + status }), {});
    assert.equal(result.status, status);
    assert.equal(result.ok, false);
  }
});
test('B11/T04 CRUD via real Nest routes and tenant/session/CSRF', async () => {
  const ep = await createRest('crud');
  assert.equal((await api('GET', '', undefined, '')).status, 401);
  assert.equal((await api('PATCH', '/' + ep.id, { name: 'blocked' }, ownerCookie, false)).status, 403);
  const list = await api('GET');
  assert.equal(list.status, 200);
  assert.ok((await list.json()).some(e => e.id === ep.id));
  assert.equal((await api('GET', '/' + ep.id)).status, 200);
  assert.equal((await api('GET', '/' + ep.id, undefined, outsiderCookie)).status, 404);
  assert.equal((await api('PATCH', '/' + ep.id, { name: 'wrong' }, outsiderCookie)).status, 404);
  assert.equal((await api('DELETE', '/' + ep.id, undefined, outsiderCookie)).status, 404);
  const patched = await api('PATCH', '/' + ep.id, { name: 'renamed' });
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).name, 'renamed');
  assert.equal((await api('DELETE', '/' + ep.id)).status, 204);
  assert.equal((await api('GET', '/' + ep.id)).status, 404);
});
test('B12/T04 admin test and MCP use same REST behavior', async () => {
  const ep = await createRest('parity', { method: 'POST', inputSchema });
  const data = { body: { name: 'parity' } };
  const r = await api('POST', '/' + ep.id + '/test', data);
  assert.equal(r.status, 200);
  const admin = await r.json();
  const mcp = await call(hub, 'plugway-rest', 'call_api_endpoint', { slug: 'parity', ...data });
  assert.ok(!mcp.isError);
  const result = body(mcp);
  for (const k of ['endpoint', 'method', 'status', 'ok', 'body']) assert.deepEqual(result[k], admin[k]);
  const count = fixture.hits.length;
  assert.equal((await api('POST', '/' + ep.id + '/test', { body: {} })).status, 400);
  assert.equal((await call(hub, 'plugway-rest', 'call_api_endpoint', { slug: 'parity', body: {} })).isError, true);
  assert.equal(fixture.hits.length, count);
});
test('B13/T04 unscoped grant and foreign endpoint denied before I/O', async () => {
  await createRest('foreign', {}, outsiderCookie);
  const denied = await makeHub(emptyGrant);
  const count = fixture.hits.length;
  assert.equal((await call(denied, 'plugway-rest', 'parity')).isError, true);
  assert.equal((await call(hub, 'plugway-rest', 'foreign')).isError, true);
  assert.equal(fixture.hits.length, count);
});
test('B14/T04 disabled endpoint not discovered or executed', async () => {
  await createRest('disabled-fixture', { enabled: false });
  const count = fixture.hits.length;
  const result = await call(hub, 'plugway-rest', 'list_api_endpoints');
  assert.ok(!result.isError);
  assert.ok(!body(result).endpoints.some(e => e.slug === 'disabled-fixture'));
  assert.equal((await call(hub, 'plugway-rest', 'disabled-fixture')).isError, true);
  assert.equal(fixture.hits.length, count);
});
test('B15/T04 exactly two public hub tools and scoped discovery', async () => {
  const list = await hub.listTools();
  assert.deepEqual(list.tools.map(t => t.name).sort(), ['call_mcp_tool', 'list_mcp_tools']);
  const found = await hub.callTool({ name: 'list_mcp_tools', arguments: { mcp: 'fake-remote', query: 'echo fixture' } });
  assert.ok(!found.isError);
  assert.ok(body(found).results.some(t => t.tool === 'echo_fixture'));
  const detail = await hub.callTool({ name: 'list_mcp_tools', arguments: { mcp: 'fake-remote', tool: 'echo_fixture' } });
  assert.equal(body(detail).tools[0].inputSchema.type, 'object');
});
test('B16/T04 real HTTP MCP upstream call and trace persisted', async () => {
  const count = fixture.mcpCalls;
  const result = await call(hub, 'fake-remote', 'echo_fixture', { message: 'local' });
  assert.ok(!result.isError);
  assert.equal(result.content[0].text, 'local');
  assert.equal(fixture.mcpCalls, count + 1);
  const log = await prisma.callLog.findFirst({ where: { grantId: grant.id, mcp: 'fake-remote', tool: 'echo_fixture', discovery: false } });
  assert.equal(log?.status, 'ok');
  assert.ok(log?.id);
});
test('B16-extra fake stdio MCP through SDK (not runner sandbox)', async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, 'fixtures/mcp.cjs')], env: { PATH: process.env.PATH ?? '' }, stderr: 'pipe' });
  const client = new Client({ name: 'stdio-baseline', version: '1.0.0' });
  try {
    await client.connect(transport);
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['echo_fixture']);
    const r = await client.callTool({ name: 'echo_fixture', arguments: { message: 'stdio' } });
    assert.equal(r.content[0].text, 'stdio');
  } finally { await client.close(); }
});
test('B18/RN-14 token accumulator survives log deletion and isolates users', async () => {
  const baseline = await prisma.accountTokenTotal.findUnique({ where: { userId: outsider.id } });
  const created = await prisma.callLog.create({ data: { userId: outsider.id, mcp: 'test', tool: 'fixture', status: 'ok', durationMs: 1, requestBytes: 8, responseBytes: 12, inputTokens: 2, outputTokens: 3 } });
  const aggregate = await prisma.accountTokenTotal.findUniqueOrThrow({ where: { userId: outsider.id } });
  assert.equal(aggregate.inputTokens, (baseline?.inputTokens ?? 0n) + 2n);
  assert.equal(aggregate.outputTokens, (baseline?.outputTokens ?? 0n) + 3n);
  const ownerTotal = await prisma.accountTokenTotal.findUniqueOrThrow({ where: { userId: owner.id } });
  assert.equal(ownerTotal.userId, owner.id);
  await prisma.callLog.delete({ where: { id: created.id } });
  assert.deepEqual(await prisma.accountTokenTotal.findUnique({ where: { userId: outsider.id } }), aggregate);
});
test('Fixture controls: redirect and delay local; external fetch refused', async () => {
  await core.executeRestEndpoint(endpoint({ url: fixture.origin + '/redirect' }), {});
  assert.equal(fixture.hits.at(-1).pathname, '/echo');
  assert.equal((await core.executeRestEndpoint(endpoint({ url: fixture.origin + '/delay' }), {})).ok, true);
  assert.throws(() => fetch('http://127.0.0.1:1/'), /outside fixture/);
});

test('T12 admin/MCP protected responses, explicit policy, trace and CallLog sanitized', async () => {
  const ep = await createRest('safe-response', { url: fixture.origin + '/header-echo', headers: [{ name: 'X-Fixture-Token', value: sentinel, secret: true }] });
  assert.equal(ep.responsePolicy, 'metadata_only');
  const admin = await api('POST', '/' + ep.id + '/test', {});
  assert.equal(admin.status, 200);
  const a = await admin.json();
  assert.equal(a.body, null);
  assert.equal(a.redacted, true);
  assert.ok(a.traceId);
  assert.ok(!JSON.stringify(a).includes(sentinel));
  const m = await call(hub, 'plugway-rest', 'call_api_endpoint', { slug: 'safe-response', responsePolicy: 'redacted_body' });
  assert.equal(body(m).body, null, 'agent cannot opt in');
  assert.ok(!JSON.stringify(m).includes(sentinel));
  const trace = m._meta['plugway/trace_id'];
  assert.ok(trace);
  assert.ok(await prisma.callLog.findUnique({ where: { id: trace } }));
  const updated = await api('PATCH', '/' + ep.id, { responsePolicy: 'redacted_body' });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).responsePolicy, 'redacted_body');
  const optin = await call(hub, 'plugway-rest', 'call_api_endpoint', { slug: 'safe-response' });
  assert.equal(body(optin).body, null, 'echo suppressed even when trusted');
  assert.ok(!JSON.stringify(optin).includes(sentinel));
  const changed = await api('PATCH', '/' + ep.id, { url: fixture.origin + '/echo' });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).responsePolicy, 'metadata_only');
  const invalid = { headers: { 'X-Extra': sentinel + '\n' } };
  const failure = await api('POST', '/' + ep.id + '/test', invalid);
  assert.equal(failure.status, 400);
  const failBody = await failure.json();
  assert.equal(failBody.code, 'REST_VALIDATION');
  assert.ok(failBody.traceId);
  const failedMcp = await call(hub, 'plugway-rest', 'call_api_endpoint', { slug: 'safe-response', ...invalid });
  assert.equal(failedMcp.isError, true);
  assert.equal(body(failedMcp).code, 'REST_VALIDATION');
  const log = await prisma.callLog.findUniqueOrThrow({ where: { id: failedMcp._meta['plugway/trace_id'] } });
  assert.equal(log.error, 'REST_VALIDATION');
  assert.ok(!JSON.stringify([failBody, failedMcp, log]).includes(sentinel));
});

test('B19 per-credential allowedTools and allowedEndpoints restrict discovery and execution', async () => {
  const epAllowed = await createRest('cred-ep-allowed');
  const epBlocked = await createRest('cred-ep-blocked');
  const tok = core.newAccessToken();
  const scopedGrant = await prisma.accessGrant.create({
    data: {
      userId: owner.id,
      type: 'token',
      name: 'scoped-tools-and-endpoints',
      tokenHash: tok.hash,
      tokenPrefix: tok.display,
      installations: {
        create: [
          { installationId: remote.id, allowedTools: [] },
          {
            installationId: builtin.id,
            allowedTools: ['list_api_endpoints', 'get_api_endpoint', 'call_api_endpoint'],
            allowedEndpoints: [epAllowed.id],
          },
        ],
      },
    },
  });
  const scopedHub = await makeHub(scopedGrant);

  // 1. Remote MCP with allowedTools=[] hides tools and denies call before I/O
  const remoteList = await scopedHub.callTool({ name: 'list_mcp_tools', arguments: { mcp: 'fake-remote' } });
  assert.ok(!remoteList.isError);
  assert.equal(body(remoteList).tools.length, 0);
  const mcpCallsBefore = fixture.mcpCalls;
  const deniedTool = await call(scopedHub, 'fake-remote', 'echo_fixture', { message: 'nope' });
  assert.equal(deniedTool.isError, true);
  assert.ok(!deniedTool.content[0].text.includes('echo_fixture'), 'must not reflect unauthorized tool name');
  assert.equal(fixture.mcpCalls, mcpCallsBefore);

  // 2. Builtin REST with allowedEndpoints=[epAllowed.id] never leaks blocked endpoint in discovery or execution
  const restDiscovery = await scopedHub.callTool({ name: 'list_mcp_tools', arguments: { mcp: 'plugway-rest', tool: 'call_api_endpoint' } });
  assert.ok(!restDiscovery.isError);
  const discText = JSON.stringify(body(restDiscovery));
  assert.ok(discText.includes('cred-ep-allowed'));
  assert.ok(!discText.includes('cred-ep-blocked'), 'blocked endpoint must not leak in list_mcp_tools');

  const epList = await call(scopedHub, 'plugway-rest', 'list_api_endpoints');
  assert.ok(!epList.isError);
  assert.deepEqual(body(epList).endpoints.map((e) => e.slug), ['cred-ep-allowed']);

  const hitsBefore = fixture.hits.length;
  const blockedGet = await call(scopedHub, 'plugway-rest', 'get_api_endpoint', { slug: 'cred-ep-blocked' });
  assert.equal(blockedGet.isError, true);
  const blockedCall = await call(scopedHub, 'plugway-rest', 'call_api_endpoint', { slug: 'cred-ep-blocked' });
  assert.equal(blockedCall.isError, true);
  assert.equal(fixture.hits.length, hitsBefore, 'blocked REST endpoint must not trigger upstream I/O');

  const okCall = await call(scopedHub, 'plugway-rest', 'call_api_endpoint', { slug: 'cred-ep-allowed' });
  assert.ok(!okCall.isError);
  assert.equal(fixture.hits.length, hitsBefore + 1);
});
