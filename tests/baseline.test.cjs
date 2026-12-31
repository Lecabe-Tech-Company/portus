const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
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
const { StoredValuesController } = require('../apps/api/dist/stored-values/stored-values.controller');
const { AccountController } = require('../apps/api/dist/account/account.controller');
const { RestEndpointsController } = require('../apps/api/dist/rest-endpoints/rest-endpoints.controller');
const { RestEndpointsService } = require('../apps/api/dist/rest-endpoints/rest-endpoints.service');
const { SessionGuard } = require('../apps/api/dist/common/session');
const { csrfGuard } = require('../apps/api/dist/common/csrf');
const { buildHubServer } = require('../apps/mcp/dist/hub');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { AUDIO, startFixture } = require('./fixtures/http.cjs');

class BaselineModule {}
Module({ controllers: [RestEndpointsController, StoredValuesController, AccountController], providers: [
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
async function makeHub(g, fileStore) {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const server = buildHubServer({ userId: g.userId, grantId: g.id }, undefined, fileStore);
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

test('bulk activation enables all 112 drafts of the selected API once', async () => {
  const [bulkOwner, bulkCookie] = await newUser('bulk');
  const service = await prisma.restService.create({ data: { userId: bulkOwner.id, name: 'Bulk', slug: 'bulk' } });
  const draft = { userId: bulkOwner.id, serviceId: service.id, name: 'Bulk', method: 'GET',
    headers: core.encryptEndpointHeaders([]), url: fixture.origin + '/echo', enabled: false };
  await prisma.restEndpoint.createMany({
    data: Array.from({ length: 112 }, (_, i) => ({ ...draft, slug: 'bulk-' + i })),
  });
  const unassigned = await createRest('bulk-unassigned', { enabled: false }, bulkCookie);
  const installation = await prisma.installation.create({ data: {
    userId: bulkOwner.id, slug: 'plugway-rest', name: 'REST', transport: 'builtin', status: 'ok',
    config: core.encryptJson({ values: {} }),
  } });
  const activate = (cookie) => api('POST', '/activate-drafts', { serviceId: service.id }, cookie);
  assert.equal((await activate(outsiderCookie)).status, 400);
  assert.deepEqual(await (await activate(bulkCookie)).json(), { count: 112 });
  const cacheKey = { installationId: installation.id };
  await prisma.toolCache.delete({ where: cacheKey });
  assert.deepEqual(await (await activate(bulkCookie)).json(), { count: 0 });
  assert.ok(await prisma.toolCache.findUnique({ where: cacheKey }));
  assert.equal(await prisma.restEndpoint.count({ where: { serviceId: service.id, enabled: true } }), 112);
  assert.equal((await prisma.restEndpoint.findUniqueOrThrow({ where: { id: unassigned.id } })).enabled, false);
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
test('B15/T04 fixed public hub tools and scoped discovery', async () => {
  const list = await hub.listTools();
  assert.deepEqual(list.tools.map(t => t.name).sort(), ['call_mcp_tool', 'import_plugin', 'list_mcp_tools', 'prepare_skill_download', 'read_skill', 'search_skills']);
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

test('new endpoints deliver the whole body to the agent, and sanitizing is a switch', async () => {
  const ep = await createRest('new-audio', { url: fixture.origin + '/audio', headers: [{ name: 'X-Fixture-Token', value: sentinel, secret: true }] });
  assert.equal(ep.responsePolicy, 'redacted_body');
  const callAudio = async () => body(await call(hub, 'plugway-rest', 'call_api_endpoint', { slug: 'new-audio' }));
  assert.equal((await callAudio()).body.audio.data, AUDIO);
  assert.equal((await api('PATCH', '/' + ep.id, { responsePolicy: 'metadata_only' })).status, 200);
  assert.equal((await callAudio()).body, null);
  assert.equal((await api('PATCH', '/' + ep.id, { responsePolicy: 'redacted_body' })).status, 200);
  assert.equal((await callAudio()).body.audio.data, AUDIO);
});

test('audio reaches the agent as a temporary link that downloads the decoded file', async t => {
  const express = require('express');
  const { TemporaryFiles } = require('../apps/mcp/dist/temporary-files');
  const directory = path.join(os.tmpdir(), 'plugway-files-' + randomUUID());
  const gateway = express();
  const listener = gateway.listen(0, '127.0.0.1');
  await new Promise(resolve => listener.once('listening', resolve));
  const base = 'http://127.0.0.1:' + listener.address().port;
  allowedOrigins.add(base);
  t.after(async () => { listener.closeAllConnections(); listener.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const audio = Buffer.from(AUDIO, 'base64');
  const files = new TemporaryFiles(directory, base + '/files', { ttlMs: 60_000, maxTotalBytes: audio.length * 2 });
  gateway.get('/files/:token', files.serve);
  const client = await makeHub(grant, files);

  await createRest('audio-link', { url: fixture.origin + '/audio', headers: [{ name: 'X-Fixture-Token', value: sentinel, secret: true }] });
  const link = async () => body(await call(client, 'plugway-rest', 'call_api_endpoint', { slug: 'audio-link' })).body.audio.data;
  const first = await link();
  assert.equal(first.contentType, 'audio/wav');
  assert.equal(first.bytes, audio.length);
  assert.ok(new Date(first.expiresAt) > new Date());
  const download = await fetch(first.fileUrl);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'audio/wav');
  assert.match(download.headers.get('content-disposition'), /^attachment; filename="arquivo\.wav"$/);
  assert.ok(Buffer.from(await download.arrayBuffer()).equals(audio));
  assert.equal((await fetch(base + '/files/inexistente')).status, 404);
  const names = await fs.readdir(directory);
  assert.ok(!names.includes(first.fileUrl.split('/').at(-1)), 'disk never holds the token');

  // Sem espaço, sai o mais antigo.
  const second = await link();
  await link();
  assert.equal((await fetch(first.fileUrl)).status, 404);
  assert.equal((await fetch(second.fileUrl)).status, 200);

  const expired = new TemporaryFiles(directory + '-expired', base + '/expired', { ttlMs: -1, maxTotalBytes: audio.length });
  gateway.get('/expired/:token', expired.serve);
  const old = await expired.save({ bytes: Buffer.from('x'), contentType: 'audio/wav' });
  assert.equal((await fetch(old.fileUrl)).status, 404);
  await fs.rm(directory + '-expired', { recursive: true, force: true });
});

test('T12 admin/MCP protected responses, explicit policy, trace and CallLog sanitized', async () => {
  const ep = await createRest('safe-response', { url: fixture.origin + '/header-echo', responsePolicy: 'metadata_only', headers: [{ name: 'X-Fixture-Token', value: sentinel, secret: true }] });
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

function valueApi(method,route='',data,cookie=ownerCookie,csrf=true){
  return fetch(apiOrigin+'/api/stored-values'+route,{method,headers:{...(cookie?{cookie}:{}),...(csrf?{'x-requested-with':'plugway'}:{}),'content-type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});
}
async function makeVariable(name,value,cookie=ownerCookie){
  const r=await valueApi('POST','',{name,kind:'variable',value},cookie);
  assert.equal(r.status,201);return r.json();
}
test('E3 CRUD via session, CSRF, tenant, CAS and strict payload',async()=>{
  assert.equal((await valueApi('GET','',undefined,null)).status,401);
  assert.equal((await valueApi('POST','',{name:'BLOCKED',kind:'variable',value:'x'},ownerCookie,false)).status,403);
  const v=await makeVariable('CRUD_VAR','');
  assert.equal(v.value,'');assert.equal(v.revision,1);
  assert.equal((await valueApi('GET','/'+v.id,undefined,outsiderCookie)).status,404);
  assert.equal((await valueApi('GET','/'+v.id+'/where-used',undefined,outsiderCookie)).status,404);
  assert.equal((await valueApi('PATCH','/'+v.id,{revision:1,value:'x'},outsiderCookie)).status,404);
  assert.equal((await valueApi('DELETE','/'+v.id,{revision:1},outsiderCookie)).status,404);
  assert.equal((await valueApi('POST','',{name:'CRUD_VAR',kind:'variable',value:'x'})).status,409);
  assert.equal((await valueApi('POST','',{name:'INJECTED',kind:'variable',value:'x',userId:outsider.id})).status,400);
  const r=await valueApi('PATCH','/'+v.id,{revision:1,value:'updated'});
  assert.equal(r.status,200);assert.equal((await r.json()).revision,2);
  assert.equal((await valueApi('DELETE','/'+v.id,{revision:1})).status,409);
  assert.equal((await valueApi('DELETE','/'+v.id,{revision:2})).status,204);
});
test('E3 variable path/query/header via actual loopback, protected aliases and Where Used',async()=>{
  const variable=await makeVariable('E3_COMPANY','company-fixture');
  const ep=await createRest('e3-variable',{url:fixture.origin+'/items/{company}',urlParams:[
    {name:'company',in:'path',sourceKey:'tenant',variableName:'E3_COMPANY'},
    {name:'filter',in:'query',sourceKey:'filterAlias',variableName:'E3_COMPANY'}
  ],headers:[{name:'X-Fixture-Token',secret:true,template:'{{variables.E3_COMPANY}}'}]});
  assert.equal(ep.headers[0].value,null);assert.equal(ep.headers[0].template,'{{variables.E3_COMPANY}}');
  assert.equal(ep.urlParams[0].variableName,'E3_COMPANY');assert.equal(Object.hasOwn(ep.urlParams[0],'variableRef'),false);
  const used=await valueApi('GET','/'+variable.id+'/where-used');assert.equal(used.status,200);assert.deepEqual((await used.json()).map(e=>e.id),[ep.id]);
  const r=await api('POST','/'+ep.id+'/test',{headers:{'x-fixture-token':'ignored'}});
  assert.equal(r.status,200);assert.equal(fixture.hits.at(-1).pathname,'/items/company-fixture');
  assert.deepEqual(fixture.hits.at(-1).query,[['filter','company-fixture']]);assert.equal(fixture.hits.at(-1).protectedHeader,'company-fixture');
  for(const args of [{params:{tenant:'evil'}},{query:{FILTER:'evil'}},{query:{'filter[]':['evil']}},{pathParams:{company:'evil'}},{body:{filterAlias:'evil'},query:{extra:'ok'}}]){
    const count=fixture.hits.length;const res=await api('POST','/'+ep.id+'/test',args);
    assert.equal(res.status,400);assert.equal((await res.json()).code,'REST_REFERENCE_INVALID');assert.equal(fixture.hits.length,count);
  }
  const discovered=body(await call(hub,'plugway-rest','get_api_endpoint',{slug:ep.slug}));
  assert.ok(!JSON.stringify(discovered).includes('E3_COMPANY'));assert.ok(!JSON.stringify(discovered).includes(variable.id));
  assert.ok(!JSON.stringify(discovered).includes('company-fixture'));assert.equal(discovered.urlParams[0].protected,true);
  const blocked=await valueApi('DELETE','/'+variable.id,{revision:1});assert.equal(blocked.status,409);
  const next=await valueApi('PATCH','/'+variable.id,{revision:1,value:'second/company'});
  assert.equal(next.status,200);
  const result=await call(hub,'plugway-rest','call_api_endpoint',{slug:ep.slug});
  assert.equal(result.isError,undefined);assert.equal(fixture.hits.at(-1).pathname,'/items/second%2Fcompany');
  assert.equal(fixture.hits.at(-1).protectedHeader,'second/company');
  assert.equal((await api('DELETE','/'+ep.id)).status,204);
  assert.equal((await valueApi('DELETE','/'+variable.id,{revision:2})).status,204);
});
test('Hidden default query: literal and variable values, invisible to the agent and never overridable',async()=>{
  const variable=await makeVariable('HIDDEN_TENANT','tenant-fixture');
  const ep=await createRest('hidden-query',{url:fixture.origin+'/hidden?static=1',urlParams:[
    {name:'page',in:'query',sourceKey:'',type:'integer',description:'Página',required:false,defaultValue:''},
    {name:'format',in:'query',hidden:true,defaultValue:'json'},
    {name:'tenant',in:'query',hidden:true,defaultValue:'t-{{variables.HIDDEN_TENANT}}'},
  ]});
  const admin=ep.urlParams.filter(p=>p.hidden);
  assert.deepEqual(admin.map(p=>[p.name,p.defaultValue]),[['format','json'],['tenant','t-{{variables.HIDDEN_TENANT}}']]);
  assert.ok(!JSON.stringify(ep.urlParams).includes(variable.id));
  const used=await valueApi('GET','/'+variable.id+'/where-used');assert.deepEqual((await used.json()).map(e=>e.id),[ep.id]);
  const discovered=body(await call(hub,'plugway-rest','get_api_endpoint',{slug:ep.slug}));
  const text=JSON.stringify(discovered);
  for(const secret of ['format','json','tenant','HIDDEN_TENANT','tenant-fixture'])assert.ok(!text.includes(secret),secret);
  assert.deepEqual(discovered.urlParams.map(p=>p.name),['page']);
  const result=await call(hub,'plugway-rest','call_api_endpoint',{slug:ep.slug,query:{page:2,FORMAT:'xml','tenant[]':['evil'],extra:'ok'},params:{tenant:'evil2',format:'csv'}});
  assert.equal(result.isError,undefined);
  const hit=fixture.hits.at(-1);
  assert.equal(hit.pathname,'/hidden');
  assert.deepEqual(hit.query.filter(([k])=>k!=='static'&&k!=='page'&&k!=='extra'),[['format','json'],['tenant','t-tenant-fixture']]);
  assert.deepEqual(hit.query.find(([k])=>k==='page'),['page','2']);
  assert.ok(!JSON.stringify(result).includes('tenant-fixture'));assert.ok(!JSON.stringify(result).includes('format=json'));
  for(const urlParams of [
    [{name:'format',in:'query',hidden:true,defaultValue:'a'},{name:'FORMAT',in:'query',hidden:true,defaultValue:'b'}],
    [{name:'format',in:'query',hidden:true,defaultValue:'a'},{name:'f',in:'query',sourceKey:'format'}],
    [{name:'format',in:'query',hidden:true,defaultValue:'{{secrets.ANY}}'}],
    [{name:'format',in:'query',hidden:true,defaultValue:'{{variables.DOES_NOT_EXIST}}'}],
  ]){
    const r=await api('PATCH','/'+ep.id,{urlParams});assert.equal(r.status,400,JSON.stringify(urlParams));
  }
  const kept=await api('PATCH','/'+ep.id,{description:'still hidden'});assert.equal(kept.status,200);
  await call(hub,'plugway-rest','call_api_endpoint',{slug:ep.slug});
  assert.deepEqual(fixture.hits.at(-1).query.find(([k])=>k==='tenant'),['tenant','t-tenant-fixture']);
  assert.equal((await api('DELETE','/'+ep.id)).status,204);
  assert.equal((await valueApi('DELETE','/'+variable.id,{revision:1})).status,204);
});
test('E3 invalid reference compilation is atomic and denies cross tenant/type/AST injection',async()=>{
  const foreign=await makeVariable('FOREIGN_ONLY','not-shared',outsiderCookie);
  const own=await makeVariable('OWN_REF','original');
  const ep=await createRest('e3-atomic',{urlParams:[{name:'company',in:'query',variableName:own.name}]});
  for(const data of [
    {urlParams:[{name:'company',in:'query',variableName:foreign.name}]},
    {urlParams:[{name:'company',in:'query',variableRef:{id:own.id,name:own.name,kind:'variable'}}]},
    {headers:[{name:'X-Test',secret:true,template:'{{secrets.OWN_REF}}'}]},
    {headers:[{name:'X-Test',secret:true,template:'{{variables.OWN_REF}} trailing-text'}]},
    {urlParams:[{name:'company',in:'query',variableName:own.name},{name:'other',in:'query',sourceKey:'COMPANY'}]},
    {url:fixture.origin+'/echo?Company=evil'},
  ]){
    const r=await api('PATCH','/'+ep.id,data);assert.equal(r.status,400);
    const refs=await prisma.restEndpointStoredValueRef.findMany({where:{endpointId:ep.id,userId:owner.id}});
    assert.deepEqual(refs.map(r=>r.storedValueId),[own.id]);
  }
  const raw=await prisma.restEndpoint.findUniqueOrThrow({where:{id:ep.id}});
  assert.equal(raw.url,fixture.origin+'/echo');
});
test('E3 secret CRUD, reuse, rotation, egress and sanitization through simulated HTTPS transport',async()=>{
  // Synthetic DNS and request seam only for the reserved fixture hostname; never an external socket.
  const store=require('../packages/core/dist/stored-values').storedValueStore;
  const net=require('../packages/core/dist/net');
  const transport=require('../packages/core/dist/pinned-http');
  const oldResolve=store.resolve,oldAssert=net.assertPublicUrl,oldSend=transport.pinnedHttpRequest;
  const origin='https://secrets.fixture.test', testSecret='e3-secret-'+randomUUID(), nextSecret='e3-rotated-'+randomUUID();
  const outbound=[];
  try{
    store.resolve=async raw=>{const url=new URL(raw);assert.equal(url.origin,origin);return {url,address:'8.8.8.8',family:4,local:false};};
    net.assertPublicUrl=async raw=>{const url=new URL(raw);if(url.origin===origin)return url;return oldAssert(raw);};
    transport.pinnedHttpRequest=async(url,opts)=>{
      if(url.origin!==origin)return oldSend(url,opts);
      opts.onDispatch?.();opts.signal.throwIfAborted();outbound.push({url:url.toString(),headers:opts.headers});
      return new Response(JSON.stringify({echo:opts.headers.Authorization}),{status:200,headers:{'content-type':'application/json'}});
    };
    const create=await valueApi('POST','',{name:'REUSED_API_TOKEN',kind:'secret',value:testSecret,allowedOrigins:[origin]});
    assert.equal(create.status,201);
    const s=await create.json();assert.equal(Object.hasOwn(s,'value'),false);assert.equal(Object.hasOwn(s,'ciphertext'),false);
    const hdr=[{name:'Authorization',secret:true,template:'Bearer {{secrets.REUSED_API_TOKEN}}'}];
    const ep1=await createRest('e3-secret-one',{url:origin+'/one',headers:hdr,responsePolicy:'redacted_body'});
    const ep2=await createRest('e3-secret-two',{url:origin+'/two',headers:hdr,responsePolicy:'redacted_body'});
    for(const ep of [ep1,ep2]){
      const res=await call(hub,'plugway-rest','call_api_endpoint',{slug:ep.slug,headers:{authorization:'Bearer attacker'}});
      assert.equal(body(res).body,null);assert.ok(!JSON.stringify(res).includes(testSecret));
      assert.equal(outbound.at(-1).headers.Authorization,'Bearer '+testSecret);
    }
    assert.equal((await (await valueApi('GET','/'+s.id+'/where-used')).json()).length,2);
    const update=await valueApi('PATCH','/'+s.id,{revision:1,value:nextSecret});assert.equal(update.status,200);
    const rotated=await api('POST','/'+ep1.id+'/test',{});assert.equal(rotated.status,200);assert.equal(outbound.at(-1).headers.Authorization,'Bearer '+nextSecret);
    assert.ok(!(await rotated.text()).includes(nextSecret));
    const exportResult=await fetch(apiOrigin+'/api/account/export',{headers:{cookie:ownerCookie}});
    assert.equal(exportResult.status,200);const exported=await exportResult.text();
    const stored=await prisma.storedValue.findUniqueOrThrow({where:{id:s.id}});
    assert.ok(!exported.includes(testSecret)&&!exported.includes(nextSecret)&&!exported.includes(stored.ciphertext));
    const wrong=await api('PATCH','/'+ep1.id,{url:fixture.origin+'/echo'});assert.equal(wrong.status,400);
    const cached=await prisma.toolCache.findUnique({where:{installationId:builtin.id}});
    assert.ok(!JSON.stringify(cached).includes('REUSED_API_TOKEN'));assert.ok(!JSON.stringify(cached).includes(nextSecret));
    const denied=await valueApi('DELETE','/'+s.id,{revision:2});assert.equal(denied.status,409);
    await api('DELETE','/'+ep1.id);await api('DELETE','/'+ep2.id);
    assert.equal((await valueApi('DELETE','/'+s.id,{revision:2})).status,204);
  }finally{store.resolve=oldResolve;net.assertPublicUrl=oldAssert;transport.pinnedHttpRequest=oldSend;}
});

test('Hidden default query with Secret: HTTPS authorized origin only, masked everywhere the agent looks',async()=>{
  const store=require('../packages/core/dist/stored-values').storedValueStore;
  const net=require('../packages/core/dist/net');
  const transport=require('../packages/core/dist/pinned-http');
  const oldResolve=store.resolve,oldAssert=net.assertPublicUrl,oldSend=transport.pinnedHttpRequest;
  const origin='https://hidden-secret.fixture.test', apiKey='hq-secret-'+randomUUID();
  const outbound=[];
  try{
    store.resolve=async raw=>{const url=new URL(raw);assert.equal(url.origin,origin);return {url,address:'8.8.8.8',family:4,local:false};};
    net.assertPublicUrl=async raw=>{const url=new URL(raw);if(url.origin===origin)return url;return oldAssert(raw);};
    transport.pinnedHttpRequest=async(url,opts)=>{
      if(url.origin!==origin)return oldSend(url,opts);
      opts.onDispatch?.();opts.signal.throwIfAborted();outbound.push(url.toString());
      return new Response(JSON.stringify({echo:url.search}),{status:200,headers:{'content-type':'application/json'}});
    };
    const create=await valueApi('POST','',{name:'HQ_API_KEY',kind:'secret',value:apiKey,allowedOrigins:[origin]});
    assert.equal(create.status,201);const secret=await create.json();
    const ep=await createRest('hidden-secret',{url:origin+'/v1/items',responsePolicy:'redacted_body',urlParams:[
      {name:'api_key',in:'query',hidden:true,defaultValue:'{{secrets.HQ_API_KEY}}'},
    ]});
    assert.equal(ep.urlParams[0].defaultValue,'{{secrets.HQ_API_KEY}}');
    assert.ok(!JSON.stringify(ep).includes(apiKey));
    const discovered=body(await call(hub,'plugway-rest','get_api_endpoint',{slug:ep.slug}));
    assert.ok(!JSON.stringify(discovered).includes('api_key'));assert.ok(!JSON.stringify(discovered).includes('HQ_API_KEY'));
    const res=await call(hub,'plugway-rest','call_api_endpoint',{slug:ep.slug,query:{api_key:'attacker',q:'x'}});
    assert.equal(res.isError,undefined);
    const sent=new URL(outbound.at(-1));
    assert.deepEqual(sent.searchParams.getAll('api_key'),[apiKey]);assert.equal(sent.searchParams.get('q'),'x');
    assert.ok(!JSON.stringify(res).includes(apiKey));assert.equal(body(res).url,origin);
    const tested=await api('POST','/'+ep.id+'/test',{});assert.equal(tested.status,200);assert.ok(!(await tested.text()).includes(apiKey));
    assert.deepEqual((await (await valueApi('GET','/'+secret.id+'/where-used')).json()).map(e=>e.id),[ep.id]);
    // Secret fora da origem autorizada (ou sem HTTPS) é recusado ao salvar.
    assert.equal((await api('PATCH','/'+ep.id,{url:fixture.origin+'/echo'})).status,400);
    const other=await createRest('hidden-secret-http');
    assert.equal((await api('PATCH','/'+other.id,{urlParams:[{name:'k',in:'query',hidden:true,defaultValue:'{{secrets.HQ_API_KEY}}'}]})).status,400);
    await api('DELETE','/'+ep.id);await api('DELETE','/'+other.id);
    assert.equal((await valueApi('DELETE','/'+secret.id,{revision:1})).status,204);
  }finally{store.resolve=oldResolve;net.assertPublicUrl=oldAssert;transport.pinnedHttpRequest=oldSend;}
});
test('E3 #18 inline header value supports spaced and unspaced references, protects automatically',async()=>{
  const v=await makeVariable('INLINE_TESTE','abc123');
  const forms=[
    {value:'Bearer {{ variables.INLINE_TESTE }}',secret:false},
    {value:'Bearer {{variables.INLINE_TESTE}}',secret:true,template:null},
    {template:'Bearer {{ variables.INLINE_TESTE }}',secret:true},
  ];
  for(const [i,form] of forms.entries()){
    const ep=await createRest('inline-ref-'+i,{headers:[{name:'X-Fixture-Token',...form}]});
    assert.equal(ep.headers[0].secret,true);
    assert.equal(ep.headers[0].value,null);
    assert.equal(ep.headers[0].template,'Bearer {{variables.INLINE_TESTE}}');
    const r=await api('POST','/'+ep.id+'/test',{headers:{'x-fixture-token':'override'}});
    assert.equal(r.status,200);
    assert.equal(fixture.hits.at(-1).protectedHeader,'Bearer abc123');
    const refs=await prisma.restEndpointStoredValueRef.findMany({where:{userId:owner.id,endpointId:ep.id}});
    assert.deepEqual(refs.map(x=>x.storedValueId),[v.id]);
  }
  const use=await valueApi('GET','/'+v.id+'/where-used');
  assert.equal((await use.json()).length,3);
});
test('E3 #18 malformed/missing inline reference rejected atomically; legacy literal fails closed and save repairs',async()=>{
  const v=await makeVariable('INLINE_REPAIR','resolved');
  const ep=await createRest('inline-repair');
  for(const value of ['Bearer {{ variables.MISSING }}','Bearer {{ variables.INLINE_REPAIR }','Bearer {{ variables.inline_repair }}','Bearer {{ secrets.INLINE_REPAIR }}']){
    const r=await api('PATCH','/'+ep.id,{headers:[{name:'X-Fixture-Token',value,secret:false}]});
    assert.equal(r.status,400);
  }
  await prisma.restEndpoint.update({where:{id:ep.id},data:{headers:core.encryptEndpointHeaders([{name:'X-Fixture-Token',value:'Bearer {{ variables.INLINE_REPAIR }}',secret:false}])}});
  const before=fixture.hits.length;
  const denied=await api('POST','/'+ep.id+'/test',{});
  assert.equal(denied.status,400);assert.equal((await denied.json()).code,'REST_REFERENCE_INVALID');assert.equal(fixture.hits.length,before);
  const detail=await (await api('GET','/'+ep.id)).json();
  assert.equal(detail.headers[0].value,null);
  const repaired=await api('PATCH','/'+ep.id,{headers:[{name:'X-Fixture-Token',value:'',secret:true,template:null}]});
  assert.equal(repaired.status,200);assert.equal((await repaired.json()).headers[0].template,'Bearer {{variables.INLINE_REPAIR}}');
  const result=await api('POST','/'+ep.id+'/test',{});
  assert.equal(result.status,200);assert.equal(fixture.hits.at(-1).protectedHeader,'Bearer resolved');
  const refs=await prisma.restEndpointStoredValueRef.findMany({where:{userId:owner.id,endpointId:ep.id}});
  assert.deepEqual(refs.map(x=>x.storedValueId),[v.id]);
});
