const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const baseUrl = 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';
assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DATABASE_URL, baseUrl);
const { PrismaClient } = require('@prisma/client');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'packages/core/prisma');
const latest = '20261130024000_account_token_total';
const policyMigration = '20261130033000_rest_response_policy';
const storedValuesMigration = '20261130040000_stored_values';
const grantEndpointsMigration = '20261130050000_grant_allowed_endpoints';
const restServicesMigration = '20261130060000_rest_services';
const restServiceAuthMigration = '20261130070000_rest_service_auth';
const restEndpointHooksMigration = '20261130080000_rest_endpoint_hooks';
const connectorLogosMigration = '20261130090000_connector_logos';
const grantAdminToolsMigration = '20261130100000_grant_admin_tools';
const previous = ['20261127041227_init', '20261127210000_call_tokens', '20261130000000_rest_endpoints'];

test('B17/T59 migration of populated legacy schema and repeat deploy', { timeout: 120000 }, async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugway-migrations-'));
  const schemaName = 'baseline_upgrade_' + randomUUID().replaceAll('-', '');
  const url = baseUrl + '?schema=' + schemaName;
  const admin = new PrismaClient({ datasourceUrl: baseUrl });
  let db;
  try {
    // Generated schema identifier, never a supplied identifier. Dedicated disposable DB only.
    await admin.$executeRawUnsafe('CREATE SCHEMA "' + schemaName + '"');
    const dir = path.join(temp, 'migrations');
    fs.mkdirSync(dir);
    fs.copyFileSync(path.join(source, 'schema.prisma'), path.join(temp, 'schema.prisma'));
    fs.copyFileSync(path.join(source, 'migrations/migration_lock.toml'), path.join(dir, 'migration_lock.toml'));
    const copy = (name) => fs.cpSync(path.join(source, 'migrations', name), path.join(dir, name), { recursive: true });
    previous.forEach(copy);
    function deploy() {
      const p = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', path.join(temp, 'schema.prisma')], {
        cwd: root, env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', timeout: 45000,
      });
      assert.equal(p.status, 0, 'migration command failed: ' + (p.error?.message ?? p.stderr ?? ''));
    }
    deploy();
    db = new PrismaClient({ datasourceUrl: url });
    const user = await db.user.create({ data: { email: 'legacy@example.test', name: 'Legacy', passwordHash: 'fixture' } });
    await db.$executeRawUnsafe('INSERT INTO "RestEndpoint" ("id","userId","slug","name","url","headers","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,NOW())', randomUUID(), user.id, 'legacy', 'Legacy', 'http://127.0.0.1:1/never-called', 'fixture-ciphertext-placeholder');
    await db.callLog.create({ data: { userId: user.id, mcp: 'legacy', tool: 'legacy', status: 'ok', durationMs: 1, requestBytes: 9, responseBytes: 5 } });
    copy(latest);
    deploy();
    let total = await db.accountTokenTotal.findUniqueOrThrow({ where: { userId: user.id } });
    assert.equal(total.inputTokens, 3n);
    assert.equal(total.outputTokens, 2n);
    copy(policyMigration);
    deploy();
    const afterPolicy = await db.restEndpoint.findUniqueOrThrow({
      where: { userId_slug: { userId: user.id, slug: 'legacy' } },
      select: { id: true, responsePolicy: true, headers: true },
    });
    assert.equal(afterPolicy.responsePolicy, 'metadata_only');
    assert.equal(afterPolicy.headers, 'fixture-ciphertext-placeholder');
    copy(storedValuesMigration);
    deploy();
    assert.equal(await db.storedValue.count(), 0);
    assert.equal(await db.restEndpointStoredValueRef.count(), 0);
    const legacy = await db.restEndpoint.findUniqueOrThrow({
      where: { userId_slug: { userId: user.id, slug: 'legacy' } },
      select: { id: true, responsePolicy: true, headers: true },
    });
    assert.equal(legacy.headers, 'fixture-ciphertext-placeholder');
    assert.equal(legacy.responsePolicy, 'metadata_only');
    const created = await db.storedValue.create({ data: { userId: user.id, name: 'AFTER_UPGRADE', kind: 'variable', value: 'fixture' }, select: { id: true } });
    await db.restEndpointStoredValueRef.create({ data: { userId: user.id, endpointId: legacy.id, storedValueId: created.id } });
    copy(grantEndpointsMigration);
    deploy();
    copy(restServicesMigration);
    deploy();
    copy(restServiceAuthMigration);
    deploy();
    copy(restEndpointHooksMigration);
    deploy();
    copy(connectorLogosMigration);
    deploy();
    copy(grantAdminToolsMigration);
    deploy();
    const previousGrant = await db.accessGrant.create({data: {userId: user.id, type: 'token', name: 'Legacy', tokenPrefix: 'test', tokenHash: randomUUID()}, select: {id: true, tokenHash: true}});
    copy('20261202000000_skills');
    deploy();
    const oldPackageId = randomUUID();
    await db.$executeRaw`INSERT INTO "SkillPackage" ("id","userId","sourceKey","name","updatedAt") VALUES (${oldPackageId},${user.id},'github:fixture/old','Legacy package',now())`;
    const skillSource = 'https://github.com/fixture/old';
    const oldJob = randomUUID();
    await db.$executeRaw`INSERT INTO "SkillImportJob" (id, "userId", "packageId", status, source, "updatedAt") VALUES
      (${oldJob}, ${user.id}, ${oldPackageId}, 'ready', ${skillSource}, ${new Date(0)}),
      (${randomUUID()}, ${user.id}, ${oldPackageId}, 'failed', ${skillSource + '/tree/main/missing'}, ${new Date(1)})`;
    copy('20261202010000_skill_publication_version');
    copy('20261216190000_skill_package_source');
    copy('20261216200000_plugin_import_jobs');
    deploy();
    const oldPackage = await db.skillPackage.findUniqueOrThrow({where: {id: oldPackageId}, select: {publicationVersion: true, source: true}});
    assert.equal(oldPackage.publicationVersion, 0);
    assert.equal(oldPackage.source, skillSource);
    assert.equal((await db.skillImportJob.findUniqueOrThrow({ where: { id: oldJob } })).plugin, false);
    const oldServiceId = randomUUID();
    await db.$executeRaw`INSERT INTO "RestService" (id, "userId", slug, name, "authType", "authConfig", "authToken", "updatedAt")
      VALUES (${oldServiceId}, ${user.id}, 'erp-legado', 'ERP legado', 'oauth2_authorization_code', 'fixture-auth', 'fixture-token', NOW())`;
    copy('20261221170000_rest_api_definitions');
    deploy();
    const oldService = await db.restService.findUniqueOrThrow({ where: { id: oldServiceId }, select: { definitionId: true, instanceHeaders: true, authConfig: true, authToken: true } });
    assert.equal(oldService.definitionId, null);
    assert.equal(oldService.instanceHeaders, null);
    assert.equal(oldService.authConfig, 'fixture-auth');
    assert.equal(oldService.authToken, 'fixture-token');
    deploy();
    const migratedGrant = await db.accessGrant.findUniqueOrThrow({where: {id: previousGrant.id}, select: {tokenHash: true, skills: true}});
    assert.deepEqual(migratedGrant.skills, []);
    assert.equal(migratedGrant.tokenHash, previousGrant.tokenHash);
    const epAfter = await db.restEndpoint.findUniqueOrThrow({ where: { id: legacy.id }, select: { serviceId: true, useServiceAuth: true, hooks: true } });
    assert.equal(epAfter.serviceId, null);
    assert.equal(epAfter.useServiceAuth, true);
    assert.deepEqual(epAfter.hooks, { pre: [], post: [] });
    const svc = await db.restService.create({ data: { userId: user.id, slug: 'erp', name: 'ERP', sourceFormat: 'openapi3' }, select: { authType: true, authStatus: true, id: true } });
    assert.equal(svc.authType, 'none');
    assert.equal(svc.authStatus, 'idle');
    await db.restEndpoint.update({ where: { id: legacy.id }, data: { serviceId: svc.id }, select: { id: true } });
    assert.equal((await db.restEndpoint.findUniqueOrThrow({ where: { id: legacy.id }, select: { serviceId: true } })).serviceId, svc.id);
    // Deleting a service detaches endpoints (SetNull) without deleting them.
    await db.restService.delete({ where: { id: svc.id }, select: { id: true } });
    assert.equal((await db.restEndpoint.findUniqueOrThrow({ where: { id: legacy.id }, select: { serviceId: true } })).serviceId, null);
    assert.equal(await db.storedValue.count(), 1);
    assert.equal(await db.restEndpointStoredValueRef.count(), 1);
    total = await db.accountTokenTotal.findUniqueOrThrow({ where: { userId: user.id } });
    assert.equal(total.inputTokens, 3n);
    assert.equal(total.outputTokens, 2n);
  } finally {
    if (db) await db.$disconnect();
    await admin.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schemaName + '" CASCADE');
    await admin.$disconnect();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
