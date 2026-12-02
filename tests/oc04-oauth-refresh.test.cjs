// OC-04 — RN-OC-030 a 034: refresh serializado, compare-and-swap, refresh proativo, transições e aviso.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { randomBytes, randomUUID } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');
const hasDb = Boolean(process.env.DATABASE_URL);
const opts = { skip: !hasDb && 'sem DATABASE_URL' };

/** Provedor OAuth em loopback que rotaciona o refresh token: cada um vale uma vez. */
async function rotatingProvider() {
  let n = 0;
  const valid = new Set(['rt-0']);
  const stats = { refreshes: 0, rejected: 0, mode: 'ok' };
  const server = http.createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const json = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.url.startsWith('/.well-known/oauth-protected-resource')) return json(200, { resource: origin + '/mcp', authorization_servers: [origin] });
    if (req.url.startsWith('/.well-known/oauth-authorization-server')) {
      return json(200, { issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token', response_types_supported: ['code'], code_challenge_methods_supported: ['S256'] });
    }
    if (req.url === '/token') {
      let body = '';
      for await (const c of req) body += c;
      const rt = new URLSearchParams(body).get('refresh_token');
      await new Promise((r) => setTimeout(r, 150)); // janela de corrida realista
      if (stats.mode === 'down') return json(503, { error: 'temporarily_unavailable' });
      if (stats.mode === 'revoked' || !valid.delete(rt)) { stats.rejected++; return json(400, { error: 'invalid_grant' }); }
      stats.refreshes++;
      const next = 'rt-' + ++n;
      valid.add(next);
      return json(200, { access_token: 'at-' + n, token_type: 'Bearer', refresh_token: next, expires_in: 3600 });
    }
    json(404, {});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { server, origin, stats, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

async function fixture(core, origin) {
  const { prisma, encryptJson } = core;
  const run = randomUUID().slice(0, 8);
  const user = await prisma.user.create({ data: { email: `oc04-${run}@example.test`, name: 'oc04', passwordHash: 'fixture' } });
  const pin = { issuer: origin, authorizationEndpoint: origin + '/authorize', tokenEndpoint: origin + '/token' };
  const inst = await prisma.installation.create({ data: {
    userId: user.id, slug: 'oc04-' + run, name: 'Conector <b>x</b>', transport: 'http', url: origin + '/mcp', upstreamAuth: 'oauth', status: 'ok',
    config: encryptJson({ values: {}, oauthClient: { clientId: 'client', clientSecret: 'secret', pin } }),
  } });
  await prisma.upstreamOAuthToken.create({ data: {
    installationId: inst.id, tokens: encryptJson({ access_token: 'at-0', token_type: 'Bearer', refresh_token: 'rt-0' }), expiresAt: new Date(Date.now() + 60_000),
  } });
  return { user, inst, cleanup: () => prisma.user.delete({ where: { id: user.id } }) };
}

test('RN-OC-030: dois refreshes simultâneos com rotação de refresh token não derrubam a conexão', opts, async (t) => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  const core = require('../packages/core/dist');
  const { auth } = require('@modelcontextprotocol/sdk/client/auth.js');
  const p = await rotatingProvider();
  const { inst, cleanup } = await fixture(core, p.origin);
  t.after(async () => { await cleanup(); await p.close(); delete process.env.ALLOW_PRIVATE_UPSTREAMS; });

  // Dois processos (api e mcp) com instâncias próprias do provider, como em produção.
  const loaded = await core.loadInstallation(inst.id);
  const run = () => auth(core.oauthProviderFor(loaded), { serverUrl: loaded.url, fetchFn: core.oauthFetchFor(loaded) });
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results, ['AUTHORIZED', 'AUTHORIZED']);
  assert.equal(p.stats.rejected, 0, 'nenhum refresh token reaproveitado');
  const row = await core.prisma.upstreamOAuthToken.findUnique({ where: { installationId: inst.id } });
  const saved = core.decryptJson(row.tokens, null);
  assert.equal(saved.refresh_token, 'rt-' + p.stats.refreshes, 'fica o refresh token mais novo');
  assert.equal(row.refreshLockUntil, null, 'trava liberada');
});

test('RN-OC-030: compare-and-swap não apaga tokens que outro processo acabou de salvar', opts, async (t) => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  const core = require('../packages/core/dist');
  const p = await rotatingProvider();
  const { inst, cleanup } = await fixture(core, p.origin);
  t.after(async () => { await cleanup(); await p.close(); delete process.env.ALLOW_PRIVATE_UPSTREAMS; });
  const loaded = await core.loadInstallation(inst.id);

  const stale = core.oauthProviderFor(loaded);
  const params = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: 'rt-0' });
  await stale.addClientAuthentication(new Headers(), params, new URL(p.origin + '/token'), { issuer: p.origin, token_endpoint: p.origin + '/token' });
  // Outro processo salva tokens novos enquanto este falha com invalid_grant.
  await core.oauthProviderFor(loaded).saveTokens({ access_token: 'at-new', token_type: 'Bearer', refresh_token: 'rt-new' });
  await stale.invalidateCredentials('tokens');
  let saved = core.decryptJson((await core.prisma.upstreamOAuthToken.findUnique({ where: { installationId: inst.id } })).tokens, null);
  assert.equal(saved.refresh_token, 'rt-new', 'tokens novos preservados');

  // Sem corrida, a invalidação apaga.
  const fresh = core.oauthProviderFor(loaded);
  const p2 = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: 'rt-new' });
  await fresh.addClientAuthentication(new Headers(), p2, new URL(p.origin + '/token'), { issuer: p.origin, token_endpoint: p.origin + '/token' });
  await fresh.invalidateCredentials('tokens');
  saved = (await core.prisma.upstreamOAuthToken.findUnique({ where: { installationId: inst.id } })).tokens;
  assert.equal(saved, null);
});

test('RN-OC-033/031/034: refresh proativo renova, revogação vira needs_auth com evento, falha transitória não', opts, async (t) => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  const core = require('../packages/core/dist');
  const p = await rotatingProvider();
  const { inst, cleanup } = await fixture(core, p.origin);
  t.after(async () => { await cleanup(); await p.close(); delete process.env.ALLOW_PRIVATE_UPSTREAMS; });
  const { prisma } = core;
  const quiet = () => undefined;

  let r = await core.refreshExpiringOAuthTokens(100, quiet);
  assert.ok(r.refreshed >= 1);
  let row = await prisma.upstreamOAuthToken.findUnique({ where: { installationId: inst.id } });
  assert.equal(core.decryptJson(row.tokens, null).refresh_token, 'rt-1');
  assert.ok(row.expiresAt > new Date(Date.now() + 30 * 60_000), 'expiração renovada');

  // Transitório (503): continua ok, trava liberada, tokens mantidos.
  await prisma.upstreamOAuthToken.update({ where: { installationId: inst.id }, data: { expiresAt: new Date() } });
  p.stats.mode = 'down';
  await core.refreshExpiringOAuthTokens(100, quiet);
  assert.equal((await prisma.installation.findUnique({ where: { id: inst.id } })).status, 'ok');
  row = await prisma.upstreamOAuthToken.findUnique({ where: { installationId: inst.id } });
  assert.equal(row.refreshLockUntil, null);
  assert.equal(core.decryptJson(row.tokens, null).refresh_token, 'rt-1');

  // Revogado (invalid_grant): needs_auth, tokens apagados, evento com código e sem texto do provedor.
  p.stats.mode = 'revoked';
  await core.refreshExpiringOAuthTokens(100, quiet);
  const after = await prisma.installation.findUnique({ where: { id: inst.id } });
  assert.equal(after.status, 'needs_auth');
  assert.match(after.lastError, /^OAUTH_ERROR: .*\(invalid_grant\)$/);
  assert.equal((await prisma.upstreamOAuthToken.findUnique({ where: { installationId: inst.id } })).tokens, null);
  const events = await prisma.installationStatusEvent.findMany({ where: { installationId: inst.id }, orderBy: { id: 'asc' } });
  assert.deepEqual(events.map((e) => [e.fromStatus, e.toStatus, e.code]), [['ok', 'needs_auth', 'OAUTH_ERROR']]);
});

test('RN-OC-032: um e-mail por queda real, no máximo um a cada 24 h, com nome escapado', opts, async (t) => {
  const core = require('../packages/core/dist');
  const { JobsService } = require('../apps/api/dist/jobs.service');
  const { inst, user, cleanup } = await fixture(core, 'http://127.0.0.1:9');
  t.after(cleanup);
  const sent = [];
  const jobs = new JobsService({ client: { set: async () => 'OK' } }, { sendAction: async (...args) => { sent.push(args); } });
  const { prisma } = core;

  // Ação do usuário (sem código): não avisa.
  await prisma.installation.update({ where: { id: inst.id }, data: { status: 'needs_auth', lastError: null } });
  await jobs.notifyDisconnected();
  assert.equal(sent.length, 0);

  // Queda real: avisa uma vez.
  await prisma.installation.update({ where: { id: inst.id }, data: { status: 'ok' } });
  await prisma.installation.update({ where: { id: inst.id }, data: { status: 'needs_auth', lastError: 'NEEDS_AUTH: O MCP de destino precisa de nova autorização.' } });
  await jobs.notifyDisconnected();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], user.email);
  assert.match(sent[0][2], /&#60;b&#62;x&#60;\/b&#62;/, 'nome escapado');
  assert.match(sent[0][4], new RegExp(`/installations/${inst.id}$`));

  // Nova queda no mesmo dia: sem segundo e-mail.
  await prisma.installation.update({ where: { id: inst.id }, data: { status: 'ok' } });
  await prisma.installation.update({ where: { id: inst.id }, data: { status: 'needs_auth', lastError: 'OAUTH_ERROR: x' } });
  await jobs.notifyDisconnected();
  assert.equal(sent.length, 1);
});
