require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { test } = require('node:test');

const disposable = process.env.PLUGWAY_TEST_DISPOSABLE === '1'
  && process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';

test('an imported configuration stays inert and instances isolate endpoint IDs, origins and credentials', { skip: !disposable }, async t => {
  process.env.ENCRYPTION_KEY ||= randomBytes(32).toString('hex');
  const { prisma, executeRestEndpoint, assertRestEndpointInstanceUnchanged } = require('../packages/core/dist');
  const { RestApiDefinitionsController } = require('../apps/api/dist/rest-services/rest-api-definitions.controller');
  const { RestServicesService } = require('../apps/api/dist/rest-services/rest-services.service');
  const definitions = new RestApiDefinitionsController();
  const services = new RestServicesService();
  const users = [];
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.$disconnect();
  });
  for (let i = 0; i < 2; i++) {
    users.push(await prisma.user.create({ data: { name: 'Fixture', email: randomUUID() + '@example.test', passwordHash: 'fixture' } }));
  }
  const [owner, other] = users;

  const net = require('../packages/core/dist/net');
  const pinned = require('../packages/core/dist/pinned-http');
  t.mock.method(net, 'assertPublicUrl', async raw => new URL(raw));
  const dispatch = t.mock.method(pinned, 'pinnedHttpRequest', async (_url, options) => Response.json({ got: options.headers['X-Api-Key'] }));

  const definition = await definitions.save(owner, {
    name: 'API de Pedidos', slug: 'api-pedidos', description: '', baseUrl: 'https://example.test/v1',
    headerFields: [{ name: 'X-Api-Key' }],
    operations: [{ name: 'Pedidos', slug: 'pedidos', description: '', path: '/orders', method: 'GET',
      timeoutMs: 5000, urlParams: [] }],
  });
  assert.equal(await prisma.restService.count({ where: { userId: owner.id } }), 0);
  assert.equal(await prisma.restEndpoint.count({ where: { userId: owner.id } }), 0);
  await assert.rejects(definitions.get(other, definition.id), { status: 404 });
  await assert.rejects(definitions.instantiate(other, definition.id, { name: 'Outra conta', slug: 'outra', baseUrl: '' }), { status: 404 });

  const [shopA, shopB] = await Promise.all([
    definitions.instantiate(owner, definition.id, { name: 'Loja A', slug: 'loja-a', baseUrl: '' }),
    definitions.instantiate(owner, definition.id, { name: 'Loja B', slug: 'loja-b', baseUrl: 'https://example.test/conta-b/v1' }),
  ]);
  const ids = [shopA.id, shopB.id];
  const [first, second] = await Promise.all(ids.map(serviceId => prisma.restEndpoint.findFirstOrThrow({ where: { serviceId } })));
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.slug, second.slug);
  assert.equal(first.url, 'https://example.test/v1/orders');
  assert.equal(second.url, 'https://example.test/conta-b/v1/orders');
  assert.ok(!first.enabled && !second.enabled);
  assert.deepEqual([first.responsePolicy, second.responsePolicy], ['redacted_body', 'redacted_body']);
  await assert.rejects(assertRestEndpointInstanceUnchanged(owner.id, shopA.id, shopB.id));
  await assert.rejects(executeRestEndpoint(first, {}));
  assert.equal(dispatch.mock.callCount(), 0);

  const [keyA, keyB] = ['fixture-private-key-a-' + randomUUID(), 'fixture-private-key-b-' + randomUUID()];
  await services.updateInstanceHeaders(owner, shopA.id, [{ name: 'X-Api-Key', value: keyA }]);
  const safe = await services.updateInstanceHeaders(owner, shopB.id, [{ name: 'X-Api-Key', value: keyB }]);
  assert.ok(!JSON.stringify(safe).includes(keyB));
  await assert.rejects(services.updateInstanceHeaders(other, shopB.id, [{ name: 'X-Api-Key', value: 'foreign' }]), { status: 404 });

  for (const [endpoint, expectedKey] of [[first, keyA], [second, keyB]]) {
    const result = await executeRestEndpoint({ ...endpoint, enabled: true, responsePolicy: 'redacted_body' }, { headers: { 'X-Api-Key': 'agent-override' } });
    assert.equal(dispatch.mock.calls.at(-1).arguments[1].headers['X-Api-Key'], expectedKey);
    assert.ok(!JSON.stringify(result).includes(expectedKey));
  }
  assert.equal(dispatch.mock.callCount(), 2);
  await assert.rejects(executeRestEndpoint({ ...first, enabled: true, url: 'https://other.test/orders' }, {}));
  await assert.rejects(executeRestEndpoint({ ...second, enabled: true, url: first.url }, {}));
  assert.equal(dispatch.mock.callCount(), 2);

  await assert.rejects(services.remove(owner, shopA.id), { status: 400 });
  await services.remove(owner, shopA.id, true);
  assert.equal(await prisma.restEndpoint.count({ where: { id: first.id } }), 0);
  const saved = await definitions.get(owner, definition.id);
  assert.deepEqual(saved.instances.map(instance => instance.id), [shopB.id]);
  assert.equal(saved.operations.length, 1);
});
