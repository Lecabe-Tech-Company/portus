// Intent: PORT-7 — prevent Docker DNS collisions on shared Coolify networks by prefixing
// internal Plugway compose services (plugway-web, plugway-api, plugway-mcp, plugway-runner)
// while keeping gateway unchanged so Coolify domain bindings stay intact.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { parse: parseYaml } = require('yaml');

const root = path.resolve(__dirname, '..');
const coreEnv = require('../packages/core/dist/env.js');
const runnerSelftest = require('../apps/runner/dist/selftest.js');

function readCompose(relPath) {
  return parseYaml(readFileSync(path.join(root, relPath), 'utf8'));
}

function extractCaddyUpstreams(caddyText) {
  const upstreams = [];
  for (const line of caddyText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^reverse_proxy\s+(\S+)/);
    if (match) upstreams.push(match[1]);
  }
  return upstreams;
}

test('compose and Caddyfile use exclusive plugway-* service names while preserving gateway', () => {
  const prod = readCompose('docker-compose.yml');
  const local = readCompose('docker-compose.local.yml');

  const prodServices = Object.keys(prod.services);
  assert.deepEqual(
    prodServices.sort(),
    ['gateway', 'plugway-api', 'plugway-mcp', 'plugway-runner', 'plugway-web'].sort(),
  );

  assert.deepEqual(
    Object.keys(prod.services.gateway.depends_on).sort(),
    ['plugway-api', 'plugway-mcp', 'plugway-web'],
  );
  assert.deepEqual(
    Object.keys(prod.services['plugway-mcp'].depends_on),
    ['plugway-runner'],
  );
  assert.equal(prod.services['plugway-api'].environment.RUNNER_URL, 'http://plugway-runner:3003');
  assert.equal(prod.services['plugway-mcp'].environment.RUNNER_URL, 'http://plugway-runner:3003');

  // Local compose override must target the prefixed service names rather than creating bare duplicates.
  const localServices = Object.keys(local.services);
  for (const generic of ['web', 'api', 'mcp', 'runner']) {
    assert.equal(localServices.includes(generic), false, `unexpected unprefixed service ${generic} in docker-compose.local.yml`);
  }
  assert.ok(localServices.includes('gateway'));
  assert.ok(localServices.includes('plugway-api'));
  assert.ok(localServices.includes('plugway-mcp'));

  const caddyfile = readFileSync(path.join(root, 'deploy/Caddyfile'), 'utf8');
  const upstreams = extractCaddyUpstreams(caddyfile);
  assert.ok(upstreams.length >= 6);
  for (const target of upstreams) {
    const [host] = target.split(':');
    assert.ok(
      host.startsWith('plugway-') && prodServices.includes(host),
      `Caddyfile reverse_proxy target "${target}" must point to an exclusive plugway-* compose service`,
    );
  }
  assert.deepEqual(
    [...new Set(upstreams)].sort(),
    ['plugway-api:3001', 'plugway-mcp:3002', 'plugway-web:3000'],
  );
});

test('core env.runnerUrl defaults to plugway-runner and respects RUNNER_URL override', () => {
  const previous = process.env.RUNNER_URL;
  try {
    delete process.env.RUNNER_URL;
    assert.equal(coreEnv.env.runnerUrl, 'http://plugway-runner:3003');

    process.env.RUNNER_URL = 'http://custom-runner:3999';
    assert.equal(coreEnv.env.runnerUrl, 'http://custom-runner:3999');
  } finally {
    if (previous === undefined) delete process.env.RUNNER_URL;
    else process.env.RUNNER_URL = previous;
  }
});

test('runner selftest default deny targets block prefixed internal Plugway services and gateway', () => {
  const targets = runnerSelftest.DEFAULT_DENY_TARGETS.split(',').map((s) => s.trim()).filter(Boolean);
  for (const required of ['plugway-api:3001', 'plugway-mcp:3002', 'plugway-web:3000', 'gateway:80']) {
    assert.ok(targets.includes(required), `missing ${required} in DEFAULT_DENY_TARGETS`);
  }
  for (const colliding of ['api:3001', 'mcp:3002', 'web:3000']) {
    assert.equal(targets.includes(colliding), false, `unprefixed ${colliding} remains in DEFAULT_DENY_TARGETS`);
  }
});
