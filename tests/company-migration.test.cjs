// PORT-24 entrega 1, aceite 1: a migração da company só acrescenta, cada conta existente ganha exatamente 1 company,
// cada recurso passa para a company do dono, nenhuma linha antiga muda e uma chave de agente antiga continua
// usando os mesmos recursos, nas duas versões: o mesmo token passa pela autenticação e pelo hub da versão anterior real
// (outro processo, com o próprio cliente Prisma) antes da migração, depois dela, e pela versão atual. O schema de teste
// recebe as migrações anteriores, é populado e só então recebe a nova.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const baseUrl = 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';
assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1', 'Use o banco descartável');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DATABASE_URL, baseUrl);
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.SEMANTIC_SEARCH = 'off';
process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
const { PrismaClient } = require('@prisma/client');
const { startFixture } = require('./fixtures/http.cjs');
const { previousBuild, removePreviousBuild } = require('./support/previous-build.cjs');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'packages/core/prisma');
const COMPANY_MIGRATION = '20261228120000_company';
const CONFIGURED_SECRET = 'segredo-de-fixture-' + randomBytes(8).toString('hex');
const PROBE = path.join(__dirname, 'support/legacy-key-probe.cjs');
const RESOURCE_TABLES = ['Installation', 'RestService', 'RestEndpoint', 'SkillPackage', 'StoredValue', 'AccessGrant', 'RestApiDefinition'];

test('migração da company: só acrescenta, preenche cada conta e recurso, e a chave antiga usa os mesmos recursos', { timeout: 1200000 }, async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugway-company-migration-'));
  const schemaName = 'company_migration_' + randomUUID().replaceAll('-', '');
  const url = baseUrl + '?schema=' + schemaName;
  // A chamada ao destino só dá certo com a credencial configurada no endpoint.
  const fixture = await startFixture({ requiredToken: CONFIGURED_SECRET });
  const allowed = new Set([fixture.origin]);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (!allowed.has(target.origin)) throw new Error('HTTP fora da fixture negado');
    return realFetch(input, { ...init, redirect: init?.redirect ?? 'error' });
  };
  // Um único cliente: o Postgres em memória compartilha a sessão entre conexões.
  const db = new PrismaClient({ datasourceUrl: url });
  globalThis.__plugwayPrisma = db; // o core e o hub usam este mesmo cliente
  const core = require('../packages/core/dist');
  try {
    const dir = path.join(temp, 'migrations');
    fs.mkdirSync(dir);
    fs.copyFileSync(path.join(source, 'schema.prisma'), path.join(temp, 'schema.prisma'));
    fs.copyFileSync(path.join(source, 'migrations/migration_lock.toml'), path.join(dir, 'migration_lock.toml'));
    // O banco antigo é o das migrações anteriores à da company; as posteriores só entram depois dela, então
    // uma migração futura não muda o que este teste chama de "antes".
    const all = fs.readdirSync(path.join(source, 'migrations')).filter((n) => /^\d/.test(n)).sort();
    assert.ok(all.includes(COMPANY_MIGRATION), 'a migração da company deve existir');
    const earlier = all.filter((n) => n < COMPANY_MIGRATION);
    const later = all.filter((n) => n > COMPANY_MIGRATION);
    for (const name of earlier) fs.cpSync(path.join(source, 'migrations', name), path.join(dir, name), { recursive: true });
    // O Postgres em memória tem uma sessão só, e os statements preparados do cliente sobrevivem à conexão: sem DEALLOCATE o migrate colide com eles.
    const deploy = async () => {
      await db.$executeRawUnsafe('DEALLOCATE ALL').catch(() => {});
      await db.$disconnect();
      const p = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', path.join(temp, 'schema.prisma')], {
        cwd: root, env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', timeout: 90000,
      });
      assert.equal(p.status, 0, 'migrate deploy falhou: ' + (p.error?.message ?? p.stdout + p.stderr));
    };
    await deploy();

    // O hub de cada versão roda em um processo próprio e conversa com a fixture por HTTP, então o processo de teste
    // fica livre (nada de spawnSync) e solta a conexão com o banco antes, porque o Postgres em memória tem uma sessão só.
    const probe = async (root, env) => {
      await db.$executeRawUnsafe('DEALLOCATE ALL').catch(() => {});
      await db.$disconnect();
      const child = spawn(process.execPath, [PROBE], {
        cwd: root, env: { ...process.env, DATABASE_URL: url, PROBE_ROOT: root, PROBE_ALLOWED_ORIGIN: fixture.origin, PROBE_REJECT: JSON.stringify([revokedToken, unknownToken]), ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
      let out = '', err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      const timer = setTimeout(() => child.kill(), 120000);
      const [code] = await require('node:events').once(child, 'close');
      clearTimeout(timer);
      const line = out.split('\n').find((l) => l.startsWith('PROBE_RESULT:'));
      assert.ok(code === 0 && line, 'a sonda da versão em ' + root + ' falhou: ' + err.slice(-1500) + out.slice(-500));
      return JSON.parse(line.slice('PROBE_RESULT:'.length));
    };

    const insert = async (table, row) => {
      const keys = Object.keys(row);
      const enums = { transport: '"Transport"', type: '"GrantType"', kind: '"StoredValueKind"' };
      const cast = (k, v) => (enums[k] ? '::' + enums[k] : v !== null && typeof v === 'object' && !(v instanceof Date) ? '::jsonb' : '');
      await db.$executeRawUnsafe(`INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map((k, i) => '$' + (i + 1) + cast(k, row[k])).join(',')})`,
        ...keys.map((k) => (row[k] !== null && typeof row[k] === 'object' && !(row[k] instanceof Date) ? JSON.stringify(row[k]) : row[k])));
    };
    const now = new Date();
    const ids = Object.fromEntries(['ana', 'bruno', 'caio'].map((n) => [n, randomUUID()]));
    for (const [name, id] of Object.entries(ids)) await insert('User', { id, email: name + '@example.test', name: name.toUpperCase(), passwordHash: 'fixture', updatedAt: now });
    const rest = (u) => ({ id: randomUUID(), userId: ids[u], slug: 'plugway-rest', name: 'REST', transport: 'builtin', config: core.encryptJson({ values: {} }), updatedAt: now });
    const github = (u) => ({ id: randomUUID(), userId: ids[u], slug: 'github', name: 'GitHub', transport: 'http', config: core.encryptJson({ values: {} }), updatedAt: now });
    const anaRest = rest('ana'), anaGithub = github('ana'), brunoGithub = github('bruno'), brunoRest = rest('bruno');
    for (const row of [anaRest, anaGithub, brunoGithub, brunoRest]) await insert('Installation', row);
    const service = { id: randomUUID(), userId: ids.ana, slug: 'omie', name: 'Omie', updatedAt: now };
    await insert('RestService', service);
    const endpoint = { id: randomUUID(), userId: ids.ana, serviceId: service.id, slug: 'clientes', name: 'Clientes', url: fixture.origin + '/echo', headers: core.encryptEndpointHeaders([{ name: 'x-fixture-token', value: CONFIGURED_SECRET, secret: true }]), updatedAt: now };
    await insert('RestEndpoint', endpoint);
    await insert('RestApiDefinition', { id: randomUUID(), userId: ids.ana, slug: 'omie-definicao', name: 'Omie', operations: [], headerFields: [], createdAt: now });
    await insert('RestEndpoint', { id: randomUUID(), userId: ids.bruno, slug: 'clientes', name: 'Clientes do Bruno', url: fixture.origin + '/echo', headers: core.encryptEndpointHeaders([]), updatedAt: now });
    const variable = { id: randomUUID(), userId: ids.ana, name: 'LOJA', kind: 'variable', value: '1', updatedAt: now };
    await insert('StoredValue', variable);
    await db.$executeRawUnsafe(`INSERT INTO "StoredValue" ("id","userId","name","kind","ciphertext","allowedOrigins","updatedAt") VALUES ($1,$2,'TOKEN','secret',$3,ARRAY['https://example.test'],now())`,
      randomUUID(), ids.ana, 'v1.' + 'A'.repeat(16) + '.' + 'B'.repeat(22) + '.' + 'C'.repeat(8));
    await insert('RestEndpointStoredValueRef', { userId: ids.ana, endpointId: endpoint.id, storedValueId: variable.id });
    const pack = { id: randomUUID(), userId: ids.bruno, sourceKey: 'github:fixture/skills', name: 'Pacote', updatedAt: now };
    await insert('SkillPackage', pack);
    await insert('Skill', { id: randomUUID(), packageId: pack.id, key: 'skill-um' });
    const anaToken = 'plw_' + randomBytes(24).toString('hex');
    const revokedToken = 'plw_' + randomBytes(24).toString('hex');
    const unknownToken = 'plw_' + randomBytes(24).toString('hex');
    const brunoToken = 'plw_' + randomBytes(24).toString('hex');
    const anaKey = { id: randomUUID(), userId: ids.ana, type: 'token', name: 'chave antiga', tokenPrefix: anaToken.slice(0, 10), tokenHash: core.sha256(anaToken) };
    const brunoKey = { id: randomUUID(), userId: ids.bruno, type: 'token', name: 'chave do bruno', tokenPrefix: brunoToken.slice(0, 10), tokenHash: core.sha256(brunoToken) };
    await insert('AccessGrant', { id: randomUUID(), userId: ids.ana, type: 'token', name: 'chave revogada', tokenPrefix: revokedToken.slice(0, 10), tokenHash: core.sha256(revokedToken), revokedAt: now });
    await insert('AccessGrant', anaKey);
    await insert('AccessGrant', brunoKey);
    await insert('AccessGrantInstallation', { grantId: anaKey.id, installationId: anaRest.id });
    await insert('AccessGrantInstallation', { grantId: anaKey.id, installationId: anaGithub.id });
    await insert('AccessGrantInstallation', { grantId: brunoKey.id, installationId: brunoGithub.id });
    await insert('AccessGrantInstallation', { grantId: brunoKey.id, installationId: brunoRest.id });

    // Cada coluna de cada tabela que já existe, para provar que nenhuma linha antiga muda.
    const tables = (await db.$queryRawUnsafe(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY 1`)).map((r) => r.t);
    const columns = {};
    for (const t of tables) {
      columns[t] = (await db.$queryRawUnsafe(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`, t)).map((r) => r.c);
    }
    const snapshot = async () => {
      const out = {};
      for (const t of tables) {
        const list = columns[t].map((c) => `"${c}"`).join(',');
        const [r] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n, coalesce(md5(string_agg(r::text, '|' ORDER BY r::text)), '') AS h FROM (SELECT ${list} FROM "${t}") r`);
        out[t] = r;
      }
      return out;
    };
    // Versão anterior real, sobre o banco antigo: a mesma chave autentica, enxerga os recursos e chama o destino com a credencial.
    // Roda antes do retrato porque atualizar o cache de tools da instalação REST grava na linha dela.
    const oldRoot = previousBuild();
    const received = () => fixture.hits.filter((h) => h.pathname === '/echo' && h.protectedHeader === CONFIGURED_SECRET).length;
    const legacyBefore = await probe(oldRoot, { PROBE_TOKEN: anaToken, PROBE_REFRESH_INSTALLATION: anaRest.id });
    assert.equal(received(), 1, 'a chamada da versão anterior chega ao destino com a credencial configurada');
    assert.deepEqual(legacyBefore.mcps, ['github', 'plugway-rest']);
    // Cada conta vê só a própria lista, inteira e estruturada; a comparação entre versões é a do objeto todo.
    assert.deepEqual(legacyBefore.endpoints.map((e) => [e.slug, e.name]), [['clientes', 'Clientes']]);
    assert.deepEqual(legacyBefore.call, { isError: false });
    assert.equal(legacyBefore.rejected.length, 2);
    assert.ok(legacyBefore.rejected.every((m) => /inválido ou revogado/.test(m)), 'tokens revogado e desconhecido devem ser rejeitados: ' + legacyBefore.rejected);
    const brunoBefore = await probe(oldRoot, { PROBE_TOKEN: brunoToken, PROBE_CALL: 'no', PROBE_REFRESH_INSTALLATION: brunoRest.id });
    assert.deepEqual(brunoBefore.mcps, ['github', 'plugway-rest']);
    assert.deepEqual(brunoBefore.endpoints.map((e) => [e.slug, e.name]), [['clientes', 'Clientes do Bruno']]);
    const before = await snapshot();
    assert.ok(before.User.n === 3 && before.Installation.n === 4 && before.StoredValue.n === 2 && before.AccessGrantInstallation.n === 4);
    const legacyKeyScope = async (grantId) => (await db.$queryRawUnsafe(
      `SELECT i."slug" AS s FROM "AccessGrantInstallation" a JOIN "Installation" i ON i."id" = a."installationId" WHERE a."grantId" = $1 ORDER BY 1`, grantId)).map((r) => r.s);
    const scopeBefore = await legacyKeyScope(anaKey.id);
    assert.deepEqual(scopeBefore, ['github', 'plugway-rest']);
    fs.cpSync(path.join(source, 'migrations', COMPANY_MIGRATION), path.join(dir, COMPANY_MIGRATION), { recursive: true });
    await deploy();

    const after = await snapshot();
    assert.deepEqual(after, before, 'alguma linha antiga mudou (contagem ou conteúdo das colunas existentes)');

    const [{ n: users }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "User"`);
    const [{ n: companies }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Company"`);
    assert.equal(users, 3);
    assert.equal(companies, 3);
    const perUser = await db.$queryRawUnsafe(`SELECT u."name" AS n, count(c."id")::int AS c, min(c."name") AS company FROM "User" u LEFT JOIN "Company" c ON c."ownerId" = u."id" GROUP BY u."id", u."name" ORDER BY 1`);
    assert.deepEqual(perUser, [{ n: 'ANA', c: 1, company: 'Company de ANA' }, { n: 'BRUNO', c: 1, company: 'Company de BRUNO' }, { n: 'CAIO', c: 1, company: 'Company de CAIO' }]);
    for (const t of RESOURCE_TABLES) {
      const [r] = await db.$queryRawUnsafe(`SELECT count(*)::int AS total, count(*) FILTER (WHERE c."ownerId" = r."userId")::int AS right FROM "${t}" r LEFT JOIN "Company" c ON c."id" = r."companyId"`);
      assert.ok(r.total > 0, t + ' sem linhas no teste');
      assert.equal(r.right, r.total, t + ': recurso fora da company do dono');
    }
    const [{ n: lonely }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Installation" i JOIN "Company" c ON c."id" = i."companyId" WHERE c."ownerId" = $1`, ids.caio);
    assert.equal(lonely, 0, 'conta sem recursos continua sem recursos');

    // Versão anterior sobre o banco migrado: grava conta e instalação sem conhecer a company.
    const diana = randomUUID();
    await insert('User', { id: diana, email: 'diana@example.test', name: 'DIANA', passwordHash: 'fixture', updatedAt: now });
    await insert('Installation', { ...github('ana'), userId: diana });
    const [dianaRow] = await db.$queryRawUnsafe(`SELECT c."name" AS company, (SELECT count(*)::int FROM "Installation" i WHERE i."companyId" = c."id") AS installations FROM "Company" c WHERE c."ownerId" = $1`, diana);
    assert.deepEqual(dianaRow, { company: 'Company de DIANA', installations: 1 });
    const [{ v }] = await db.$queryRawUnsafe(`SELECT max("revision")::int AS v FROM "StoredValue"`);
    assert.equal(v, 1, 'a revisão do valor guardado não pode avançar com o preenchimento');
    const [{ n: guards }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = '"StoredValue"'::regclass AND tgname = 'StoredValue_identity_revision_guard' AND tgenabled = 'O'`);
    assert.equal(guards, 1, 'a trava do valor guardado deve voltar a ficar ligada');
    const revisionJump = await db.$executeRawUnsafe(`UPDATE "StoredValue" SET "revision" = 5 WHERE "id" = $1`, variable.id).then(() => null, (e) => e.meta?.code);
    assert.equal(revisionJump, '23514');

    for (const name of later) fs.cpSync(path.join(source, 'migrations', name), path.join(dir, name), { recursive: true });
    if (later.length) await deploy();

    // Chave antiga depois da migração: a versão atual e a versão anterior (a volta) dão exatamente o que deram antes.
    const current = await probe(root, { PROBE_TOKEN: anaToken });
    assert.deepEqual(current, legacyBefore, 'a versão atual deve dar à chave antiga o mesmo que a anterior dava');
    assert.equal(received(), 2, 'a chamada da versão atual chega ao destino com a credencial configurada');
    const rolledBack = await probe(oldRoot, { PROBE_TOKEN: anaToken });
    assert.deepEqual(rolledBack, legacyBefore, 'a versão anterior sobre o banco migrado deve dar à chave antiga o mesmo que dava antes');
    assert.equal(received(), 3, 'a chamada da volta chega ao destino com a credencial configurada');
    assert.ok(!fixture.hits.some((h) => h.pathname === '/echo' && h.protectedHeader !== CONFIGURED_SECRET), 'nenhuma chamada chega sem a credencial');
    assert.deepEqual(await probe(root, { PROBE_TOKEN: brunoToken, PROBE_CALL: 'no' }), brunoBefore, 'a segunda conta deve ver a mesma lista na versão atual');
    assert.deepEqual(await probe(oldRoot, { PROBE_TOKEN: brunoToken, PROBE_CALL: 'no' }), brunoBefore, 'a segunda conta deve ver a mesma lista na volta');
    assert.deepEqual(await legacyKeyScope(anaKey.id), scopeBefore, 'o escopo gravado da chave antiga não pode mudar');
    const [kept] = await db.$queryRawUnsafe(`SELECT "tokenHash" AS h FROM "AccessGrant" WHERE "id" = $1`, anaKey.id);
    assert.equal(kept.h, anaKey.tokenHash);
  } finally {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await db.$disconnect();
    await fixture.close();
    globalThis.fetch = realFetch;
    fs.rmSync(temp, { recursive: true, force: true });
    removePreviousBuild();
  }
});
