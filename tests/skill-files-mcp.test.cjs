const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Redis } = require('ioredis');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { prisma, sha256, resultText } = require('../packages/core/dist');
const { buildHubServer } = require('../apps/mcp/dist/hub');
const { saveBundle } = require('../apps/api/dist/skills/importer-archive');
const { SkillsService } = require('../apps/api/dist/skills/skills.service');
const { readFile } = require('node:fs/promises');
const { buffer } = require('node:stream/consumers');
const { gzipSync } = require('node:zlib');
const tar = require('tar-stream');
const AdmZip = require('adm-zip');
const http = require('@plugway/core/dist/pinned-http');

const disposable = process.env.PLUGWAY_TEST_DISPOSABLE === '1' &&
  process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test' &&
  process.env.REDIS_URL === 'redis://127.0.0.1:56379';

test('MCP lists and reads authorized ZIP entries by revision and issues file-only tickets', { skip: !disposable }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'plugway-mcp-files-'));
  const previousDirectory = process.env.SKILL_ARTIFACT_DIR;
  process.env.SKILL_ARTIFACT_DIR = directory;
  t.after(async () => {
    if (previousDirectory === undefined) delete process.env.SKILL_ARTIFACT_DIR;
    else process.env.SKILL_ARTIFACT_DIR = previousDirectory;
    await rm(directory, { force: true, recursive: true });
  });
  const redis = new Redis(process.env.REDIS_URL);
  const user = await prisma.user.create({ data: { email: randomUUID() + '@example.test', name: 'MCP files', passwordHash: 'fixture' } });
  t.after(async () => {
    await prisma.callLog.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await redis.quit();
    await prisma.$disconnect();
  });
  const pkg = await prisma.skillPackage.create({ data: { userId: user.id, sourceKey: 'files', name: 'Files',
    skills: { create: [{ key: 'source' }, { key: 'alias' }] } }, include: { skills: true } });
  const source = pkg.skills.find(s => s.key === 'source');
  const alias = pkg.skills.find(s => s.key === 'alias');
  const text = Buffer.from('Açúcar 🧭\n');
  const binary = Buffer.from([0, 255, 68, 49, 13]);
  async function bundle(content) {
    return saveBundle(new Map([
      ['src/code.ts', { data: content, mode: 0o644 }],
      ['data/bits.bin', { data: binary, mode: 0o644 }],
      ['data/control.bin', { data: Buffer.from([65, 1, 66]), mode: 0o644 }],
      ['data/empty.bin', { data: Buffer.alloc(0), mode: 0o644 }],
    ]), directory);
  }
  const one = await bundle(text);
  const two = await bundle(Buffer.from('different revision'));
  function variant(a, client, platform = 'any') {
    return { ...a, client, platform, skillKeys: ['source', 'alias'], instructions: '', requiresInstaller: false };
  }
  async function publish(revision, artifacts) {
    const row = await prisma.skillRevision.create({ data: {
      packageId: pkg.id, revision, publishedAt: new Date(), selectedSkillIds: [source.id, alias.id], provenance: {},
      manifest: {
        artifacts,
        skills: pkg.skills.map(s => ({ key: s.key, name: s.key, description: s.key, body: s.key, references: {},
          dependencies: s.id === alias.id ? ['source'] : [], explicitOnly: false })),
      },
    } });
    await prisma.skillPackage.update({ where: { id: pkg.id }, data: { publishedRevisionId: row.id } });
    return row.id;
  }
  const original = await publish('one', [variant(one, 'codex'), variant(one, 'claude-code')]);
  const latest = await publish('two', [variant(one, 'codex'), variant(one, 'claude-code'), variant(two, 'claude-code', 'win32-x64')]);
  async function connect(skillIds) {
    const grant = await prisma.accessGrant.create({ data: {
      userId: user.id, type: 'token', name: 'fixture', tokenHash: randomUUID(), tokenPrefix: 'fixture',
      skills: { create: skillIds.map(skillId => ({ skillId })) },
    } });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const server = buildHubServer({ userId: user.id, grantId: grant.id }, redis);
    const client = new Client({ name: 'test-skill-files', version: '1' });
    await server.connect(st);
    await client.connect(ct);
    await client.listTools();
    t.after(async () => { await client.close(); await server.close(); });
    return { grant, call: (name, args) => client.callTool({ name, arguments: args }) };
  }
  const full = await connect([source.id, alias.id]);
  const partial = await connect([alias.id]);
  const pinned = { skillId: source.id, revisionId: original };
  const active = { skillId: source.id, revisionId: latest };
  const read = (options) => full.call('read_skill', { ...pinned, ...options });
  function ok(response) {
    assert.ok(!response.isError, resultText(response));
    const data = JSON.parse(response.content[0].text);
    if (response.structuredContent) {
      const { ok, kind, ...payload } = response.structuredContent;
      assert.equal(ok, true);
      assert.ok(['skill', 'files', 'file'].includes(kind));
      assert.deepEqual(payload, data);
    }
    return data;
  }
  function error(response) {
    assert.equal(response.isError, true);
    return resultText(response);
  }

  const base = ok(await read({}));
  assert.equal(base.body, 'source');
  assert.match(base.files, /listFiles/);
  assert.ok(!JSON.stringify(base).includes('src/code.ts'));
  const paths = [];
  let offset = 0;
  do {
    const page = ok(await read({ listFiles: true, offset, limit: 2 }));
    assert.equal(page.artifactSha256, one.sha256);
    assert.equal(page.offset, offset);
    assert.ok(page.files.length <= 2);
    paths.push(...page.files.map(f => f.path));
    offset = page.nextOffset;
    if (offset !== null) assert.equal(offset, paths.length);
    else assert.equal(page.total, paths.length);
  } while (offset !== null);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of ['data/bits.bin', 'src/code.ts', 'data/control.bin', 'data/empty.bin']) assert.ok(paths.includes(path));

  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const file = 'src/code.ts';
  const whole = ok(await read({ file }));
  assert.deepEqual({ encoding: whole.encoding, content: whole.content, total: whole.total, byteLength: whole.byteLength,
    sha256: whole.sha256, path: whole.path, nextOffset: whole.nextOffset },
    { encoding: 'utf8', content: text.toString(), total: text.length, byteLength: text.length, sha256: hash(text), path: file, nextOffset: null });
  const chunks = [];
  for (let i = 0; i < text.length; i++) {
    const chunk = ok(await read({ file, offset: i, limit: 1, encoding: 'utf8' }));
    assert.equal(chunk.offset, i);
    assert.equal(chunk.byteLength, 1);
    assert.equal(chunk.nextOffset, i === text.length - 1 ? null : i + 1);
    assert.equal(chunk.encoding, text[i] < 128 ? 'utf8' : 'base64');
    chunks.push(Buffer.from(chunk.content, chunk.encoding));
  }
  assert.deepEqual(Buffer.concat(chunks), text);
  const bits = ok(await read({ file: 'data/bits.bin' }));
  assert.equal(bits.encoding, 'base64');
  assert.deepEqual(Buffer.from(bits.content, bits.encoding), binary);
  assert.equal(ok(await read({ file: 'data/control.bin' })).encoding, 'base64');
  assert.equal(ok(await read({ file: 'data/empty.bin' })).byteLength, 0);
  assert.equal(ok(await read({ file, offset: text.length })).nextOffset, null);
  assert.equal(ok(await read({ file, encoding: 'base64' })).encoding, 'base64');
  assert.equal(ok(await read({ file: 'data/bits.bin', encoding: 'utf8' })).encoding, 'base64');
  error(await read({ file, offset: text.length + 1 }));
  error(await read({ file, reference: 'invalid' }));
  error(await read({ file, listFiles: true }));
  error(await read({ file: '../code.ts' }));
  error(await read({ file: 'missing.bin' }));
  error(await read({ listFiles: true, limit: 101 }));
  error(await read({ file, limit: 32769 }));

  const clash = error(await read({ ...active, listFiles: true }));
  assert.ok(clash.includes(one.sha256) && clash.includes(two.sha256));
  const specific = ok(await read({ ...active, file, client: 'claude-code', platform: 'win32', arch: 'x64' }));
  assert.equal(specific.artifactSha256, two.sha256);
  assert.equal(specific.content, 'different revision');
  assert.equal(ok(await read({ ...active, sha256: one.sha256, file })).content, text.toString());
  for (const skillId of [alias.id, source.id]) {
    for (const [name, args] of [['read_skill', { listFiles: true }], ['read_skill', { file }], ['prepare_skill_download', { file }]]) {
      const denied = await partial.call(name, { ...pinned, ...args, skillId });
      assert.equal(denied._meta['plugway/status'], 'denied');
      assert.ok(!error(denied).includes(file));
      assert.ok(!JSON.stringify(denied).includes(text.toString()));
    }
  }
  const download = ok(await full.call('prepare_skill_download', { ...pinned, file: 'bits.bin' }));
  assert.equal(download.artifactSha256, one.sha256);
  assert.equal(download.sha256, hash(binary));
  assert.equal(download.path, 'data/bits.bin');
  assert.equal(download.size, binary.length);
  assert.equal(download.windowsPreparation, undefined);
  const token = new URL(download.url).pathname.split('/').pop();
  assert.match(token, /^f_[A-Za-z0-9_-]{43}$/);
  const key = 'skill:download:' + sha256(token);
  const ticket = JSON.parse(await redis.get(key));
  const ttl = await redis.ttl(key);
  assert.ok(ttl > 0 && ttl <= 300);
  assert.deepEqual(ticket, { grantId: full.grant.id, userId: user.id, skillId: source.id, revisionId: original,
    sha256: one.sha256, file: 'data/bits.bin' });
  await redis.del(key);
  await prisma.accessGrant.update({ where: { id: full.grant.id }, data: { revokedAt: new Date() } });
  error(await read({ listFiles: true }));
  error(await read({ file }));
  error(await full.call('prepare_skill_download', { ...pinned, file }));
});

test('MCP imports a complete published plugin only when granted and returns native client instructions', { skip: !disposable }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'plugway-mcp-plugin-'));
  const previousDirectory = process.env.SKILL_ARTIFACT_DIR;
  process.env.SKILL_ARTIFACT_DIR = directory;
  const redis = new Redis(process.env.REDIS_URL);
  const service = new SkillsService({ client: redis });
  const user = await prisma.user.create({ data: { email: randomUUID() + '@example.test', name: 'Plugins', passwordHash: 'fixture' } });
  const tickets = [];
  t.after(async () => {
    if (tickets.length) await redis.del(...tickets);
    await prisma.callLog.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await redis.quit();
    await prisma.$disconnect();
    if (previousDirectory === undefined) delete process.env.SKILL_ARTIFACT_DIR;
    else process.env.SKILL_ARTIFACT_DIR = previousDirectory;
    await rm(directory, { force: true, recursive: true });
  });
  const pack = tar.pack();
  const contents = buffer(pack);
  const manifest = '{"name":"writer","version":"1.0.0"}';
  pack.entry({ name: 'repo/plugins/writer/.codex-plugin/plugin.json' }, manifest);
  pack.entry({ name: 'repo/plugins/writer/.claude-plugin/plugin.json' }, manifest);
  pack.entry({ name: 'repo/plugins/writer/scripts/render.sh', mode: 0o755 }, '#!/bin/sh\n');
  pack.entry({ name: 'repo/plugins/editor/.claude-plugin/plugin.json' }, '{"name":"editor"}');
  pack.finalize();
  const archive = gzipSync(await contents);
  t.mock.method(http, 'pinnedHttpRequest', async url => url.hostname === 'api.github.com' ?
    Response.json({ sha: 'a'.repeat(40) }) : new Response(archive));
  const job = await service.enqueue(user.id, 'https://github.com/example/plugins', true);
  let result;
  for (let i = 0; i < 100; i++) {
    await service.runNext();
    result = await service.job(user.id, job.id);
    if (result.status === 'ready' || result.status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(result.status, 'ready', result.error);
  assert.equal(result.plugin, true);
  const pkg = await service.detail(user.id, result.packageId);
  const revision = pkg.revisions[0];
  const writer = revision.skills.find(s => s.name === 'writer');
  const editor = revision.skills.find(s => s.name === 'editor');
  const grant = await prisma.accessGrant.create({ data: {
    userId: user.id, type: 'token', name: 'fixture', tokenHash: randomUUID(), tokenPrefix: 'fixture',
    skills: { create: [{ skillId: writer.id }] },
  } });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const server = buildHubServer({ userId: user.id, grantId: grant.id }, redis);
  const client = new Client({ name: 'test-plugin', version: '1' });
  await server.connect(st);
  await client.connect(ct);
  t.after(async () => { await client.close(); await server.close(); });
  const call = (args, name = 'import_plugin') => client.callTool({ name, arguments: args });
  const parse = response => JSON.parse(response.content[0].text);
  assert.deepEqual(parse(await call({})).results, []);
  await service.publish(user.id, pkg.id, { revisionId: revision.id, expectedRevisionId: null,
    expectedPublicationVersion: 0, skillIds: [writer.id, editor.id] });
  const [found] = parse(await call({ query: 'writer', client: 'codex' })).results;
  assert.equal(found.pluginId, writer.id);
  assert.equal(found.revisionId, revision.id);
  assert.equal(found.targets.length, 2);
  assert.deepEqual(parse(await call({}, 'search_skills')).results, []);
  const options = { client: 'codex', pluginId: writer.id, revisionId: revision.id };
  assert.equal((await call({ ...options, pluginId: editor.id, client: 'claude-code' }))._meta['plugway/status'], 'denied');
  const prepared = parse(await call(options));
  const marketplace = prepared.installation.marketplaceFile.json;
  assert.deepEqual(marketplace.plugins[0].source, { source: 'local', path: './plugin' });
  assert.deepEqual(prepared.installation.commands[1], ['codex', 'plugin', 'add', `writer@${marketplace.name}`]);
  const claude = parse(await call({ ...options, client: 'claude-code' }));
  assert.deepEqual(claude.installation.commands[0], ['claude', '--plugin-dir', '<plugin-dir>']);
  for (const delivery of [prepared, claude]) tickets.push('skill:download:' + sha256(new URL(delivery.url).pathname.split('/').pop()));
  const token = new URL(prepared.url).pathname.split('/').pop();
  const file = await service.download(token, { setHeader() {} });
  const bytes = await buffer(file.getStream());
  assert.deepEqual(bytes, await readFile(join(directory, prepared.sha256 + '.zip')));
  assert.equal(new AdmZip(bytes).readAsText('scripts/render.sh'), '#!/bin/sh\n');
  await prisma.accessGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
  assert.equal((await call(options))._meta['plugway/status'], 'denied');
  await assert.rejects(service.download(token, { setHeader() {} }), error => error.getStatus?.() === 404);
});
