require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { CronExpression } = require('@nestjs/schedule');
const { SCHEDULE_CRON_OPTIONS } = require('@nestjs/schedule/dist/schedule.constants');
const { Redis } = require('ioredis');

const disposable = process.env.PLUGWAY_TEST_DISPOSABLE === '1'
  && process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test'
  && process.env.REDIS_URL === 'redis://127.0.0.1:56379';

async function waitUntil(check) {
  for (let attempts = 0; attempts < 300; attempts++) {
    if (await check()) return;
    await delay(25);
  }
  assert.fail('A fila de atualização não chegou ao estado esperado.');
}

test('varreduras de cinco minutos paginam, atualizam em paralelo e deduplicam entre réplicas', { skip: !disposable }, async (t) => {
  process.env.ENCRYPTION_KEY ||= randomBytes(32).toString('hex');
  const { encryptJson, prisma, remotePool } = require('../packages/core/dist');
  const { ToolRefreshService } = require('../apps/api/dist/tool-refresh.service');
  const cron = Reflect.getMetadata(SCHEDULE_CRON_OPTIONS, ToolRefreshService.prototype.enqueueRefreshes);
  assert.equal(cron.cronTime, CronExpression.EVERY_5_MINUTES);

  const redis = new Redis(process.env.REDIS_URL);
  const publisher = new ToolRefreshService({ client: redis });
  const replica = new ToolRefreshService({ client: redis });
  const run = randomUUID();
  const owner = await prisma.user.create({ data: { email: `${run}@example.test`, name: 'Fixture', passwordHash: 'fixture' } });
  const suspended = await prisma.user.create({
    data: { email: `suspended-${run}@example.test`, name: 'Fixture', passwordHash: 'fixture', suspendedAt: new Date() },
  });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const lockKeys = new Set();
  const set = redis.set.bind(redis);
  t.mock.method(redis, 'set', (key, ...args) => {
    if (key.startsWith('lock:tool-refresh:')) lockKeys.add(key);
    return set(key, ...args);
  });
  t.after(async () => {
    gate.resolve();
    await Promise.all([publisher.onModuleDestroy(), replica.onModuleDestroy()]);
    if (lockKeys.size) await redis.del(...lockKeys);
    await redis.quit();
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, suspended.id] } } });
    await prisma.$disconnect();
  });

  const row = (slug, overrides = {}) => ({
    userId: owner.id, slug, name: slug, transport: 'builtin', status: 'ok', config: encryptJson({ values: {} }), ...overrides,
  });
  const slow = await prisma.installation.create({ data: row('slow', { transport: 'http' }) });
  const recovering = await prisma.installation.create({ data: row('recovering', { transport: 'http', status: 'pending' }) });
  const healthy = await prisma.installation.create({ data: row('cached') });
  const oldCache = new Date(Date.now() - 60_000);
  await prisma.toolCache.create({ data: { installationId: healthy.id, tools: [], refreshedAt: oldCache } });
  await prisma.installation.createMany({ data: [
    ...Array.from({ length: 201 }, (_, i) => row(`batch-${i}`)),
    row('disabled', { status: 'disabled' }),
    row('needs-auth', { status: 'needs_auth' }),
    row('suspended', { userId: suspended.id }),
  ] });

  let slowCalls = 0;
  let recoveryCalls = 0;
  t.mock.method(remotePool, 'get', async (inst) => ({
    async listTools() {
      if (inst.id === slow.id) {
        slowCalls++;
        started.resolve();
        await gate.promise;
      }
      if (inst.id === recovering.id && ++recoveryCalls === 1) throw new Error('Fixture upstream unavailable');
      return { tools: [{ name: 'fixture-tool', inputSchema: { type: 'object' } }] };
    },
  }));
  const sweep = t.mock.method(publisher.queue, 'addBulk');
  const replicaSweep = t.mock.method(replica.queue, 'addBulk');

  await Promise.all([publisher.enqueueRefreshes(), replica.enqueueRefreshes()]);
  assert.equal(sweep.mock.callCount() + replicaSweep.mock.callCount(), 2);
  await started.promise;
  await waitUntil(async () => {
    const count = await prisma.toolCache.count({ where: { installation: { userId: owner.id, slug: { startsWith: 'batch-' } } } });
    const status = await prisma.installation.findUniqueOrThrow({ where: { id: recovering.id }, select: { status: true } });
    const cache = await prisma.toolCache.findUniqueOrThrow({ where: { installationId: healthy.id } });
    return count === 201 && status.status === 'error' && cache.refreshedAt > oldCache;
  });
  assert.equal(await prisma.toolCache.findUnique({ where: { installationId: slow.id } }), null);
  assert.equal(await prisma.toolCache.count({
    where: { installation: { OR: [{ userId: owner.id, status: { in: ['disabled', 'needs_auth'] } }, { userId: suspended.id }] } },
  }), 0);
  const firstCache = await prisma.toolCache.findUniqueOrThrow({ where: { installationId: healthy.id } });
  assert.ok(firstCache.refreshedAt > oldCache);

  // Libera a próxima varredura sem esperar os cinco minutos reais.
  await redis.del(...lockKeys);
  await replica.enqueueRefreshes();
  await prisma.installation.update({ where: { id: slow.id }, data: { status: 'disabled' } });
  gate.resolve();
  await waitUntil(async () => {
    const { active, waiting } = await publisher.queue.getJobCounts('active', 'waiting');
    return active + waiting === 0;
  });

  assert.equal(slowCalls, 1);
  assert.equal(recoveryCalls, 2);
  assert.equal((await prisma.installation.findUniqueOrThrow({ where: { id: recovering.id } })).status, 'ok');
  const refreshed = await prisma.installation.findUniqueOrThrow({ where: { id: healthy.id }, include: { toolCache: true } });
  assert.ok(refreshed.toolCache.refreshedAt > firstCache.refreshedAt);
  assert.deepEqual(refreshed.updatedAt, healthy.updatedAt);
  const disabled = await prisma.installation.findUniqueOrThrow({ where: { id: slow.id }, include: { toolCache: true } });
  assert.equal(disabled.status, 'disabled');
  assert.equal(disabled.toolCache, null);
});
