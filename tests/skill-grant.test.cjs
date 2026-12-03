const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
process.env.SEMANTIC_SEARCH = 'off';
const { Redis } = require('ioredis');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { prisma, sha256, oauthRequestKey, countTokens, resultText } = require('../packages/core/dist');
const { GrantsController } = require('../apps/api/dist/grants/grants.controller');
const { ConsentController } = require('../apps/api/dist/oauth/consent.controller');
const { buildHubServer, rankTools } = require('../apps/mcp/dist/hub');
const { PlugwayOAuthProvider } = require('../apps/mcp/dist/oauth-provider');

const disposable = process.env.PLUGWAY_TEST_DISPOSABLE === '1' &&
  process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test' &&
  process.env.REDIS_URL === 'redis://127.0.0.1:56379';

test('manual and OAuth grants scope search, pinned reads and shared downloads across edits, publication and revocation', { skip: !disposable }, async (t) => {
  const redis = new Redis(process.env.REDIS_URL);
  const provider = new PlugwayOAuthProvider(redis);
  const controller = new GrantsController();
  const consent = new ConsentController({ client: redis });
  const user = await prisma.user.create({ data: { name: 'Skills', email: randomUUID() + '@example.test', passwordHash: 'fixture' } });
  const other = await prisma.user.create({ data: { name: 'Other', email: randomUUID() + '@example.test', passwordHash: 'fixture' } });
  const clientId = randomUUID();
  const oauthClient = { client_id: clientId, redirect_uris: ['http://localhost/oauth'] };
  await prisma.oAuthClient.create({ data: { clientId, metadata: oauthClient } });
  t.after(async () => {
    await prisma.callLog.deleteMany({ where: { userId: user.id } });
    await prisma.user.deleteMany({ where: { id: { in: [user.id, other.id] } } });
    await prisma.oAuthClient.delete({ where: { clientId } });
    await redis.quit();
    await prisma.$disconnect();
  });
  const pkg = await prisma.skillPackage.create({ data: { userId: user.id, sourceKey: 'fixture', name: 'Fixture',
    skills: { create: [{ key: 'grill-me' }, { key: 'grilling' }] } }, include: { skills: true } });
  const alias = pkg.skills.find((s) => s.key === 'grill-me');
  const interview = pkg.skills.find((s) => s.key === 'grilling');
  const interviewPath = 'skills/grilling/SKILL.md';
  const digest = '4'.repeat(64);
  async function publish(version) {
    const skills = pkg.skills.map((s) => ({ key: s.key, name: s.key, description: 'questions about a plan',
      body: version + '-' + s.key, explicitOnly: s.id === alias.id,
      references: {
        'guide.md': version,
        'references/guide.md': 'nested guide',
        'references/grading.md': version + ' edição 🧭',
        'references/layout.txt': 'private layout A',
        'samples/layout.txt': 'private layout B',
        'references/empty.txt': '',
        'references/gag-mark.txt': 'marca 🧭',
      },
      ...(s.id === interview.id && { sourcePath: interviewPath }),
      dependencies: s.id === alias.id ? ['grilling'] : [] }));
    const revision = await prisma.skillRevision.create({ data: {
      packageId: pkg.id, revision: version, publishedAt: new Date(), provenance: {},
      selectedSkillIds: [alias.id, interview.id], manifest: { skills, artifacts: [{ filename: digest + '.zip', sha256: digest,
        size: 41, client: 'any', platform: 'any', requiresInstaller: false, skillKeys: skills.map((s) => s.key), instructions: '' }] },
    } });
    await prisma.skillPackage.update({ where: { id: pkg.id }, data: { publishedRevisionId: revision.id } });
    return revision.id;
  }
  const original = await publish('first');
  assert.deepEqual((await controller.skills(user)).map((s) => s.id).sort(), [alias.id, interview.id].sort());
  assert.deepEqual(await controller.skills(other), []);
  await assert.rejects(controller.create(other, { name: 'invalid', skillIds: [interview.id] }));
  const manual = await controller.create(user, { name: 'skills only', skillIds: [interview.id] });
  assert.deepEqual(manual.grant.installations, []);
  assert.deepEqual(manual.grant.skillIds, [interview.id]);

  const reqId = randomUUID();
  await redis.set(oauthRequestKey(reqId), JSON.stringify({ clientId, redirectUri: oauthClient.redirect_uris[0], scopes: [], codeChallenge: 'test' }), 'EX', 60);
  const consentSkills = (await consent.get(user, reqId)).skills;
  assert.equal(consentSkills.length, 2);
  assert.equal(consentSkills.find(s => s.id === interview.id).sourcePath, interviewPath);
  const approval = await consent.approve(user, reqId, { skillIds: [alias.id] });
  const code = new URL(approval.redirectUrl).searchParams.get('code');
  const tokens = await provider.exchangeAuthorizationCode(oauthClient, code);
  const auth = await provider.verifyAccessToken(tokens.access_token);
  const expectedLogs = new Map();
  const connect = async (ctx) => {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const server = buildHubServer(ctx, redis);
    const client = new Client({ name: 'fixture', version: '1' });
    await server.connect(st);
    await client.connect(ct);
    const tool = (await client.listTools()).tools.find(tool => tool.name === 'read_skill');
    assert.equal(tool.outputSchema.type, 'object');
    assert.ok(tool.outputSchema.required.includes('ok') && tool.outputSchema.required.includes('kind'));
    assert.equal(tool.outputSchema.properties.content.type, 'string');
    t.after(async () => { await client.close(); await server.close(); });
    return async (name, args) => {
      const reply = await client.callTool({ name, arguments: args });
      if (name === 'read_skill') {
        const { ok, kind, ...payload } = reply.structuredContent;
        assert.equal(reply.isError, !ok);
        if (ok) {
          assert.equal(kind, args.reference ? 'reference' : 'skill');
          assert.deepEqual(payload, JSON.parse(reply.content[0].text));
        } else {
          assert.equal(kind, 'error');
          assert.equal(payload.error, reply.content[0].text);
          assert.equal(payload.skillId, args.skillId);
          assert.equal(payload.revisionId, args.revisionId);
          assert.equal(payload.code, reply._meta?.['plugway/status'] === 'denied' ? 'denied' : 'tool_error');
        }
      }
      const traceId = reply._meta?.['plugway/trace_id'];
      assert.match(traceId, /^[0-9a-f-]{36}$/);
      assert.ok(!expectedLogs.has(traceId));
      const input = JSON.stringify(name === 'search_skills' ? { query: '', limit: 3, ...args } : args);
      const output = resultText(reply);
      expectedLogs.set(traceId, { grantId: ctx.grantId, tool: name, discovery: name === 'search_skills',
        requestBytes: Buffer.byteLength(input), responseBytes: Buffer.byteLength(output),
        inputTokens: countTokens(input), outputTokens: countTokens(output) });
      return reply;
    };
  };
  const call = await connect((await provider.verifyAccessToken(manual.token)).extra);
  const oauth = await connect(auth.extra);
  const parse = (reply) => { assert.ok(!reply.isError, reply.content[0].text); return JSON.parse(reply.content[0].text); };
  const selection = { skillId: interview.id, revisionId: original };
  const intent = parse(await call('search_skills', { query: 'question plan' })).results;
  assert.deepEqual(intent.map((s) => s.skillId), [interview.id]);
  assert.equal(intent[0].sourcePath, interviewPath);
  assert.equal(parse(await call('search_skills', { query: interviewPath })).results[0].skillId, interview.id);
  assert.equal(parse(await call('read_skill', selection)).sourcePath, interviewPath);
  assert.equal(intent[0].body, undefined);
  assert.deepEqual(parse(await oauth('search_skills', { query: 'question plan' })).results, []);
  assert.equal(parse(await oauth('search_skills', { query: 'grill-me' })).results[0].skillId, alias.id);
  const aliasDeps = parse(await oauth('read_skill', { skillId: alias.id, revisionId: original })).dependencies;
  assert.equal(aliasDeps[0].skillId, null);
  assert.equal(aliasDeps[0].reason, 'not_granted', 'dependência fora do grant explica o motivo');
  const overview = parse(await call('search_skills', { query: '', limit: 1 }));
  assert.equal(overview.results.length, 1);
  assert.ok(overview.available >= 1 && overview.available >= overview.results.length, 'available informa o total liberado');
  assert.equal((await oauth('read_skill', selection)).isError, true);
  assert.equal((await call('prepare_skill_download', { ...selection, sha256: digest })).isError, true);
  // Manifesto de revisão imutável vem do cache: leituras repetidas não o recarregam do banco.
  const originalFindUnique = prisma.skillRevision.findUnique.bind(prisma.skillRevision);
  let manifestLoads = 0;
  prisma.skillRevision.findUnique = (args) => { if (args?.select?.manifest) manifestLoads++; return originalFindUnique(args); };
  try {
    for (let i = 0; i < 3; i++) parse(await call('read_skill', selection));
  } finally { prisma.skillRevision.findUnique = originalFindUnique; }
  assert.equal(manifestLoads, 0, 'revisão já lida acima: manifesto em cache');
  const updated = await publish('second');
  assert.equal(parse(await call('search_skills', { query: 'grilling' })).results[0].revisionId, updated);
  await t.test('read_skill resolves basenames within the authorized pinned revision and reports UTF-8 lengths', async () => {
    const read = (reference) => call('read_skill', { ...selection, reference });
    const content = 'first edição 🧭';
    const expected = { ...selection, reference: 'references/grading.md', content, byteLength: Buffer.byteLength(content) };
    assert.deepEqual(parse(await read('references/grading.md')), expected);
    assert.deepEqual(parse(await read('grading.md')), expected);
    assert.deepEqual(parse(await read('guide.md')), { ...selection, reference: 'guide.md', content: 'first', byteLength: 5 });
    assert.deepEqual(parse(await read('empty.txt')), { ...selection, reference: 'references/empty.txt', content: '', byteLength: 0 });

    for (const [reference, content] of [['references/layout.txt', 'private layout A'], ['references/gag-mark.txt', 'marca 🧭']]) {
      const reply = await read(reference);
      assert.deepEqual(parse(reply), { ...selection, reference, content, byteLength: Buffer.byteLength(content) });
    }

    const ambiguous = await read('layout.txt');
    assert.equal(ambiguous.isError, true);
    const message = resultText(ambiguous);
    assert.ok(message.includes('references/layout.txt') && message.includes('samples/layout.txt'));
    assert.ok(!message.includes('private layout A') && !message.includes('private layout B'));

    for (const unavailable of ['missing.md', 'wrong/grading.md', 'Grading.md']) {
      const missing = await read(unavailable);
      assert.equal(missing.isError, true);
      assert.match(missing.structuredContent.error, /^Referência não encontrada nesta revisão\./);
      assert.match(resultText(missing), /references/);
      assert.match(resultText(missing), /prepare_skill_download/);
    }

    const denied = await oauth('read_skill', { ...selection, reference: 'layout.txt' });
    assert.equal(denied.isError, true);
    assert.equal(denied._meta['plugway/status'], 'denied');
    assert.doesNotMatch(resultText(denied), /references\/layout|samples\/layout|private layout/);
  });
  await controller.update(user, manual.grant.id, { name: 'renamed' });
  assert.equal(parse(await call('read_skill', selection)).body, 'first-grilling');
  await controller.update(user, manual.grant.id, { skillIds: [alias.id, interview.id] });
  const dl = parse(await call('prepare_skill_download', { ...selection, client: 'codex', platform: 'win32', arch: 'x64' }));
  const helper = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../apps/web/public/skills/prepare-windows.ps1'));
  assert.equal(require('node:crypto').createHash('sha256').update(helper).digest('hex'), dl.windowsPreparation.sha256);
  assert.equal(dl.windowsPreparation.arguments.SkillFolder, pkg.id);
  assert.equal(dl.windowsPreparation.arguments.Url, dl.url);
  const key = 'skill:download:' + sha256(new URL(dl.url).pathname.split('/').pop());
  const ticket = JSON.parse(await redis.get(key));
  await redis.del(key);
  assert.equal(ticket.grantId, manual.grant.id);
  assert.equal(ticket.sha256, digest);
  assert.equal(ticket.revisionId, original);
  const privateQuery = 'private-query-' + randomUUID();
  await call('search_skills', { query: privateQuery });
  const storageError = 'redis-private-' + randomUUID();
  const setFailure = t.mock.method(redis, 'set', async () => { throw new Error(storageError); });
  const failedDownload = await call('prepare_skill_download', { ...selection, sha256: digest });
  setFailure.mock.restore();
  assert.equal(failedDownload.isError, true);
  assert.ok(!resultText(failedDownload).includes(storageError));
  const refresh = await Promise.allSettled([1, 2].map(() => provider.exchangeRefreshToken(oauthClient, tokens.refresh_token)));
  assert.equal(refresh.filter((r) => r.status === 'fulfilled').length, 1);
  const rotated = refresh.find((r) => r.status === 'fulfilled').value;
  await assert.rejects(provider.verifyAccessToken(tokens.access_token));
  assert.equal((await provider.verifyAccessToken(rotated.access_token)).extra.grantId, auth.extra.grantId);
  assert.equal(parse(await oauth('read_skill', { skillId: alias.id, revisionId: original })).body, 'first-grill-me');
  await provider.revokeToken(oauthClient, { token: rotated.refresh_token });
  await assert.rejects(provider.verifyAccessToken(rotated.access_token));
  await assert.rejects(provider.exchangeRefreshToken(oauthClient, rotated.refresh_token));
  assert.equal((await oauth('read_skill', { skillId: alias.id, revisionId: original })).isError, true);
  await controller.update(user, manual.grant.id, { skillIds: [] });
  assert.deepEqual(parse(await call('search_skills', {})).results, []);
  assert.equal((await call('read_skill', selection)).isError, true);
  assert.equal((await call('prepare_skill_download', { ...selection, sha256: digest })).isError, true);
  await controller.revoke(user, manual.grant.id);
  await assert.rejects(provider.verifyAccessToken(manual.token));

  const logs = await prisma.callLog.findMany({ where: { userId: user.id } });
  assert.equal(logs.length, expectedLogs.size);
  for (const row of logs) {
    const expected = expectedLogs.get(row.id);
    assert.ok(expected);
    for (const [field, value] of Object.entries(expected)) assert.equal(row[field], value, field);
    assert.equal(row.mcp, 'plugway-skills');
    assert.equal(row.installationId, null);
    assert.equal(row.error, null);
    assert.ok(row.durationMs >= 0);
  }
  assert.ok(logs.some(row => row.tool === 'prepare_skill_download' && row.status === 'denied'));
  assert.ok(logs.some(row => row.tool === 'read_skill' && row.status === 'denied'));
  assert.equal(logs.find(row => row.id === failedDownload._meta['plugway/trace_id']).status, 'upstream_error');
  for (const sensitive of [privateQuery, storageError, 'first-grilling', 'guide.md', dl.url, new URL(dl.url).pathname.split('/').pop(), digest]) {
    assert.ok(!JSON.stringify(logs).includes(sensitive));
  }
});

test('intent search can rank one or two authorized skills with no shared words', async (t) => {
  const semantic = require('../apps/mcp/dist/semantic');
  t.mock.method(semantic, 'embedder', () => async () => [Float32Array.from([1, 0])]);
  t.mock.method(semantic, 'toolVectors', async (_embed, texts) =>
    texts.map((text) => Float32Array.from(text.includes('grilling') ? [0.8, 0.6] : [0, 1])));
  const pool = ['grilling', 'code-audit'].map((name) => ({
    id: name, slug: name, name, description: '', tools: [{ name, description: '', inputSchema: { type: 'object' } }],
  }));
  for (const candidates of [pool.slice(0, 1), pool]) {
    const results = await rankTools(candidates, 'questione meu plano', 3);
    assert.deepEqual(results.map((r) => r.e.id), ['grilling']);
  }
});
