require('reflect-metadata');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { RestImportController } = require('../apps/api/dist/rest-endpoints/rest-import.controller');
const { RestApiDefinitionsController } = require('../apps/api/dist/rest-services/rest-api-definitions.controller');
const { ZodPipe } = require('../apps/api/dist/common/zod');

function pipe(controller, method) {
  return Object.values(Reflect.getMetadata('__routeArguments__', controller, method))
    .find(argument => argument.index === 1).pipes[0];
}

const routes = [
  ['commit', pipe(RestImportController, 'commit'), { service: { mode: 'create', create: { name: 'Pedidos', slug: 'pedidos' } }, baseUrl: 'https://example.test' }],
  ['save', pipe(RestApiDefinitionsController, 'save'), { name: 'Pedidos', slug: 'pedidos', baseUrl: 'https://example.test' }],
];
const operation = i => ({ name: `Pedido ${i}`, slug: `pedido-${i}`, method: 'GET', path: `/orders/${i}` });

if (process.argv[2] === 'memory') {
  const [, validator, base] = routes.find(([name]) => name === process.argv[3]);
  const body = { ...base, operations: Array.from({ length: 20_000 }, (_, i) => ({ ...operation(i), name: '' })) };
  global.gc();
  const heapBefore = process.memoryUsage().heapUsed;
  const start = performance.now();
  try {
    if (process.argv[4] === 'before') ZodPipe.prototype.transform.call(validator, body);
    else validator.transform(body);
  } catch (error) {
    if (process.argv[4] === 'before' && error.status === 400) {
      process.stdout.write(JSON.stringify({ heapGrowth: process.memoryUsage().heapUsed - heapBefore }));
      process.exit(0);
    }
    if (process.argv[4] === 'after' && error.status === 400 && /máximo 1000 endpoints/.test(error.message)) {
      process.stdout.write(JSON.stringify({ elapsedMs: performance.now() - start, message: error.message }));
      process.exit(0);
    }
    console.error(error.message);
    process.exit(2);
  }
  process.exit(1);
} else {
  for (const [name, validator, base] of routes) {
    test(`PORT-62: ${name} accepts hundreds and rejects excess before Zod`, () => {
      const valid = { ...base, operations: Array.from({ length: 1000 }, (_, i) => operation(i)) };
      assert.equal(validator.transform(valid).operations.length, 1000);
      assert.throws(() => validator.transform({ ...valid, operations: [...valid.operations, operation(1000)] }),
        { status: 400, message: 'Selecione no máximo 1000 endpoints por importação.' });
      assert.throws(() => validator.transform({ ...base, operations: [] }), { status: 400 });
    });
    test(`PORT-62: ${name} refuses excessive imports in a bounded process`, t => {
      const run = mode => spawnSync(process.execPath, ['--max-old-space-size=128', '--expose-gc', __filename, 'memory', name, mode],
        { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      const before = run('before');
      assert.equal(before.status, 0, before.stderr);
      const previous = JSON.parse(before.stdout);
      assert.ok(previous.heapGrowth > 8 * 1024 * 1024, `Crescimento: ${previous.heapGrowth} bytes`);
      const after = run('after');
      assert.equal(after.status, 0, after.stderr);
      const result = JSON.parse(after.stdout);
      assert.match(result.message, /máximo 1000 endpoints/);
      t.diagnostic(`Sem limite: +${Math.round(previous.heapGrowth / 1024 / 1024)} MiB; com limite: ${result.elapsedMs.toFixed(2)} ms`);
    });
  }
}
