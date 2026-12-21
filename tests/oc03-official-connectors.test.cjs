// OC-03 — conectores oficiais (RN-OC-004, 020 a 022, 040 a 047).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');

const official = require('../packages/core/dist/official-connectors');
const ENV_KEYS = Object.keys(official.OFFICIAL_PROVIDERS).flatMap((p) => Object.values(official.officialEnvNames(p) ?? {}));
const SECRET = 'google-secret-' + randomBytes(8).toString('hex');

function clearEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}
function googleEnv() {
  process.env.PLUGWAY_OAUTH_GOOGLE_CLIENT_ID = 'google-client.apps.googleusercontent.com';
  process.env.PLUGWAY_OAUTH_GOOGLE_CLIENT_SECRET = SECRET;
}

test('RN-OC-041: credenciais só pelo ambiente; secret obrigatório quando o provedor exige', () => {
  clearEnv();
  assert.equal(official.officialCredentials('google'), null);
  process.env.PLUGWAY_OAUTH_GOOGLE_CLIENT_ID = 'id-only';
  assert.equal(official.officialCredentials('google'), null, 'sem secret não vale');
  googleEnv();
  assert.deepEqual(official.officialCredentials('google'), { clientId: 'google-client.apps.googleusercontent.com', clientSecret: SECRET });
  assert.deepEqual(official.officialEnvNames('github'), { clientId: 'PLUGWAY_OAUTH_GITHUB_CLIENT_ID', clientSecret: 'PLUGWAY_OAUTH_GITHUB_CLIENT_SECRET' });
  assert.deepEqual(official.officialEnvNames('asana'), { clientId: 'PLUGWAY_OAUTH_ASANA_CLIENT_ID', clientSecret: 'PLUGWAY_OAUTH_ASANA_CLIENT_SECRET' });
  assert.equal(official.officialEnvNames('linear'), null);
  assert.equal(official.officialCredentials('linear'), null);
  assert.equal(official.officialUsesAutomaticOAuth('linear'), true);
  assert.equal(official.officialUsesAutomaticOAuth('asana-command'), false);
  process.env.PLUGWAY_OAUTH_META_ADS_CLIENT_ID = 'meta-public-client';
  process.env.PLUGWAY_OAUTH_META_ADS_CLIENT_SECRET = 'must-not-be-used';
  assert.deepEqual(official.officialCredentials('meta-ads'), { clientId: 'meta-public-client', clientSecret: null });
  clearEnv();
});

test('RN-OC-040/022: primeiro lote definido no código, sem Gmail, Drive nem Google Cloud, slugs únicos', () => {
  const slugs = official.OFFICIAL_CONNECTORS.map((c) => c.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const s of ['google-calendar', 'google-docs', 'google-sheets', 'google-slides', 'google-tasks', 'google-contacts', 'google-chat', 'github', 'slack',
    'asana', 'asana-command', 'hubspot', 'zoom', 'box', 'docusign', 'linear', 'notion', 'canva', 'meta-ads', 'salesforce', 'gitlab']) {
    assert.ok(slugs.includes(s), s);
    assert.ok(official.isReservedOfficialSlug(s));
  }
  const urls = official.OFFICIAL_CONNECTORS.map((c) => c.url).join(' ');
  assert.ok(!/gmailmcp|drivemcp|bigquery|run\.googleapis/.test(urls));
  // Nenhum escopo restrito do Google (exigiria CASA) no app oficial.
  const scopes = official.OFFICIAL_CONNECTORS.map((c) => c.scopes ?? '').join(' ').split(/\s+/);
  for (const restricted of ['https://www.googleapis.com/auth/drive', 'https://www.googleapis.com/auth/drive.readonly', 'https://mail.google.com/']) {
    assert.ok(!scopes.includes(restricted), restricted);
  }
  for (const c of official.OFFICIAL_CONNECTORS) assert.ok(c.url.startsWith('https://'), c.url);
});

test('RN-OC-021: só parâmetros permitidos entram na URL de autorização', () => {
  assert.deepEqual(
    official.sanitizeAuthorizationParams({ access_type: 'offline', prompt: 'consent', client_id: 'x', redirect_uri: 'https://evil.test', state: 's', audience: 1 }),
    { access_type: 'offline', prompt: 'consent' },
  );
  assert.deepEqual(official.sanitizeAuthorizationParams(['x']), {});
});

// ---------------------------------------------------------------- com banco descartável

const hasDb = Boolean(process.env.DATABASE_URL);

test('OC-03 com banco: sincronização, catálogo, somente leitura, provider e migração', { skip: !hasDb && 'sem DATABASE_URL' }, async (t) => {
  const core = require('../packages/core/dist');
  const { prisma } = core;
  const { CatalogController } = require('../apps/api/dist/catalog/catalog.controller');
  const { AdminController } = require('../apps/api/dist/admin/admin.controller');
  const { InstallationsService } = require('../apps/api/dist/installations/installations.service');
  clearEnv();
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';

  const run = randomUUID().slice(0, 8);
  const user = await prisma.user.create({ data: { email: `oc03-${run}@example.test`, name: 'oc03', passwordHash: 'fixture', role: 'admin' } });
  const calendarUrl = 'https://calendarmcp.googleapis.com/mcp/v1';
  const community = await prisma.template.create({ data: {
    name: 'Google Calendar (comunidade)', slug: 'gcal-' + run, transport: 'http', url: calendarUrl, upstreamAuth: 'oauth',
    status: 'approved', visibility: 'public', authorId: user.id, logoUrl: 'data:image/png;base64,iVBORw0KGgo=',
  } });
  const inst = await prisma.installation.create({ data: {
    userId: user.id, templateId: community.id, slug: 'cal-' + run, name: 'Cal', transport: 'http', url: calendarUrl,
    upstreamAuth: 'oauth', config: core.encryptJson({ values: {} }), status: 'ok',
  } });
  await prisma.upstreamOAuthToken.create({ data: { installationId: inst.id, tokens: core.encryptJson({ access_token: 'old', token_type: 'Bearer' }) } });
  const cleanup = async () => {
    await prisma.installation.deleteMany({ where: { userId: user.id } });
    // Oficiais criados aqui: banco descartável, mas a suíte roda de novo no mesmo banco localmente.
    const officials = await prisma.template.findMany({ where: { official: true }, select: { id: true }, orderBy: { createdAt: 'desc' } });
    for (const o of officials) await prisma.template.delete({ where: { id: o.id } }).catch(() => undefined);
    await prisma.template.deleteMany({ where: { authorId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    clearEnv();
    delete process.env.ALLOW_PRIVATE_UPSTREAMS;
  };
  t.after(cleanup);

  // Sincronização (sem rede: os issuers não respondem no teste, então nasce sem pin).
  const logs = [];
  await official.syncOfficialConnectors((m) => logs.push(m));
  await official.syncOfficialConnectors((m) => logs.push(m));
  const officials = await prisma.template.findMany({ where: { official: true } });
  assert.equal(officials.length, official.OFFICIAL_CONNECTORS.length, 'idempotente: um por slug');
  const cal = officials.find((o) => o.slug === 'google-calendar');
  assert.equal(cal.supersedesId, community.id, 'substitui o template da comunidade com a mesma URL');
  assert.equal(cal.logoUrl, community.logoUrl, 'herda o logo');
  assert.equal(cal.status, 'approved');
  assert.equal(cal.authorId, null);
  assert.equal(cal.oauthClientId, null, 'client nunca vai para o banco');
  assert.equal(cal.oauthClientSecret, null);
  assert.deepEqual(cal.authorizationParams, { access_type: 'offline', prompt: 'consent' });

  const catalog = new CatalogController();
  const names = async () => (await catalog.catalog(user)).map((x) => x.slug);
  // Sem credenciais: oficial oculto e o da comunidade volta a aparecer (RN-OC-046).
  let visible = await names();
  assert.ok(!visible.includes('google-calendar'));
  assert.ok(visible.includes(community.slug));

  // Com credenciais e pin: o oficial aparece primeiro e o da comunidade sai.
  googleEnv();
  const pin = { oauthIssuer: 'https://accounts.google.com', oauthAuthorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth', oauthTokenEndpoint: 'https://oauth2.googleapis.com/token' };
  await prisma.template.updateMany({ where: { official: true, slug: { startsWith: 'google-' } }, data: pin });
  visible = await names();
  assert.ok(visible.includes('google-calendar'));
  assert.ok(!visible.includes(community.slug));
  assert.ok(!visible.includes('github'), 'GitHub sem credenciais continua oculto');
  const item = (await catalog.catalog(user)).find((x) => x.slug === 'google-calendar');
  assert.equal(item.official, true);
  assert.equal(item.hasStaticOAuthClient, true);
  assert.equal(item.oauthTokenEndpoint, undefined);
  assert.ok(!JSON.stringify(await catalog.catalog(user)).includes(SECRET));

  // RN-OC-044: slug reservado e oficial sem versão pela comunidade.
  await assert.rejects(catalog.submit(user, { name: 'X', slug: 'google-calendar', transport: 'http', url: 'http://127.0.0.1:9/mcp', upstreamAuth: 'oauth', configSchema: [], args: [], visibility: 'public' }), /Slug reservado/);
  await assert.rejects(catalog.submit(user, { name: 'X', slug: 'x-' + run, transport: 'http', url: 'http://127.0.0.1:9/mcp', upstreamAuth: 'oauth', configSchema: [], args: [], visibility: 'public', supersedesId: cal.id }), /Versão anterior inválida/);

  // Somente leitura no admin; sem app novo em template da comunidade (RN-OC-047).
  const admin = new AdminController();
  await assert.rejects(admin.oauthClient(cal.id, { clientId: 'x' }), /oficiais/);
  await assert.rejects(admin.updateLogo(cal.id, { logoUrl: null }), /oficiais/);
  await assert.rejects(admin.removeTemplate(cal.id), /oficiais/);
  await assert.rejects(admin.oauthClient(community.id, { clientId: 'novo-client' }), /só existe em conectores oficiais/);
  const status = await admin.officialConnectors();
  const calStatus = status.find((s) => s.slug === 'google-calendar');
  assert.deepEqual([calStatus.credentials, calStatus.pinned, calStatus.available], [true, true, true]);
  assert.deepEqual(status.find((s) => s.slug === 'github').envVars, ['PLUGWAY_OAUTH_GITHUB_CLIENT_ID', 'PLUGWAY_OAUTH_GITHUB_CLIENT_SECRET']);
  assert.ok(!JSON.stringify(status).includes(SECRET));

  const linear = officials.find(o => o.slug === 'linear');
  const linearIssuer = 'https://mcp.linear.app';
  const linearPin = { oauthIssuer: linearIssuer, oauthAuthorizationEndpoint: linearIssuer + '/authorize', oauthTokenEndpoint: linearIssuer + '/token' };
  assert.ok(!visible.includes('linear'), 'um oficial automático também precisa de pin');
  await prisma.template.update({ where: { id: linear.id }, data: linearPin });
  const linearItem = (await catalog.catalog(user)).find((x) => x.slug === 'linear');
  assert.equal(linearItem.official, true);
  assert.equal(linearItem.hasStaticOAuthClient, false);
  const linearStatus = (await admin.officialConnectors()).find(s => s.slug === 'linear');
  assert.equal(linearStatus.automatic, true);
  assert.equal(linearStatus.available, true);
  assert.deepEqual(linearStatus.envVars, []);
  const linearInst = await prisma.installation.create({ data: { userId: user.id, templateId: linear.id,
    slug: 'linear-' + run, name: 'Linear', transport: 'http', url: linear.url, upstreamAuth: 'oauth', config: core.encryptJson({ values: {} }), status: 'needs_auth' } });
  const automaticProvider = core.oauthProviderFor(await core.loadInstallation(linearInst.id));
  assert.equal(automaticProvider.usesStaticClient, false);
  assert.equal(automaticProvider.requiresFixedPin, true);
  const metadata = {
    issuer: linearIssuer, authorization_endpoint: linearPin.oauthAuthorizationEndpoint, token_endpoint: linearPin.oauthTokenEndpoint,
    registration_endpoint: linearIssuer + '/register', response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
  };
  const { auth } = require('@modelcontextprotocol/sdk/client/auth.js');
  let registrations = 0;
  const fetchFn = (override = {}) => async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return Response.json({ resource: linear.url, authorization_servers: [linearIssuer] });
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) return Response.json({ ...metadata, ...override });
    assert.equal(url.href, linearIssuer + '/register');
    assert.equal(init.method, 'POST');
    registrations++;
    return Response.json({ ...JSON.parse(init.body), client_id: 'dynamic-client', token_endpoint_auth_method: 'none' });
  };
  await assert.rejects(auth(automaticProvider, { serverUrl: linear.url, fetchFn: fetchFn({ registration_endpoint: 'https://unrelated.example/register' }) }), core.OAuthPinError);
  assert.equal(registrations, 0);
  assert.equal(await auth(automaticProvider, { serverUrl: linear.url, fetchFn: fetchFn() }), 'REDIRECT');
  assert.equal(registrations, 1);
  assert.equal(automaticProvider.authorizationUrl.pathname, '/authorize');
  await assert.rejects(automaticProvider.addClientAuthentication(new Headers(), new URLSearchParams(), 'https://unrelated.example/token'), core.OAuthPinError);

  // Migração da instalação para o oficial: tokens do client antigo são descartados.
  const service = new InstallationsService();
  const detail = await service.get(user, inst.id);
  assert.equal(detail.newerVersion.official, true);
  const upgraded = await service.upgrade(user, inst.id);
  assert.equal(upgraded.status, 'needs_auth');
  assert.equal(await prisma.upstreamOAuthToken.count({ where: { installationId: inst.id } }), 0);

  // Provider do oficial: client do ambiente, pin obrigatório, parâmetros na URL de autorização.
  const loaded = await core.loadInstallation(inst.id);
  const provider = core.oauthProviderFor(loaded);
  assert.equal(provider.requiresFixedPin, true);
  assert.equal((await provider.clientInformation()).client_secret, SECRET);
  await assert.rejects(
    provider.addClientAuthentication(new Headers(), new URLSearchParams(), new URL('https://evil.test/token'), { issuer: 'https://evil.test' }),
    (e) => e instanceof core.OAuthPinError,
  );
  provider.redirectToAuthorization(new URL('https://accounts.google.com/o/oauth2/v2/auth?client_id=x'));
  assert.equal(provider.authorizationUrl.searchParams.get('access_type'), 'offline');
  assert.equal(provider.authorizationUrl.searchParams.get('prompt'), 'consent');

  // Sem credenciais no ambiente, o provider do oficial não sobe.
  clearEnv();
  assert.throws(() => core.oauthProviderFor(loaded), /OFFICIAL_APP_UNAVAILABLE/);

  // RN-OC-045: mudança de escopos no código gera nova versão (simulada alterando a versão atual).
  googleEnv();
  await prisma.template.update({ where: { id: cal.id }, data: { oauthScopes: 'https://www.googleapis.com/auth/calendar.readonly' } });
  await official.syncOfficialConnectors(() => undefined);
  const versions = await prisma.template.findMany({ where: { official: true, slug: 'google-calendar' }, orderBy: { createdAt: 'asc' } });
  assert.equal(versions.length, 2);
  assert.equal(versions[1].supersedesId, versions[0].id);
  assert.equal(versions[1].logoUrl, community.logoUrl);
});
