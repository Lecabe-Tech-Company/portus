const assert = require('node:assert/strict');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { RunnerSandboxUnavailableError } = require('@plugway/shared');

test('RN-SBX-01: production refuses both new and existing package installations without sandbox preparation', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'plugway-runner-'));
  const envKeys = ['RUNNER_INSTALL_ROOT', 'RUNNER_SANDBOX_PREPARED', 'NODE_ENV'];
  const previousEnv = envKeys.map((key) => [key, process.env[key]]);
  t.after(() => {
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  process.env.RUNNER_INSTALL_ROOT = root;
  process.env.NODE_ENV = 'production';
  delete process.env.RUNNER_SANDBOX_PREPARED;

  const { jailArgs, JAIL_UID_MIN } = require('../apps/runner/dist/jail.js');
  const existing = 'ae9fb8f8-b884-4d99-a275-8df622ef017a';
  const fresh = '4c1791c8-3850-43ea-b68a-01337e730457';
  mkdirSync(join(root, existing));
  const cached = join(root, existing, 'package.json');
  writeFileSync(cached, '{"name":"connector-fixture","version":"1.0.0"}\n');

  for (const [index, installId] of [fresh, existing].entries()) {
    assert.throws(() => jailArgs({
      installId,
      uid: JAIL_UID_MIN + index,
      command: '/usr/local/bin/npx',
      args: ['-y', '@modelcontextprotocol/server-everything@2.1.0', 'stdio'],
    }), RunnerSandboxUnavailableError);
  }
  assert.equal(existsSync(join(root, fresh)), false);
  assert.equal(JSON.parse(readFileSync(cached, 'utf8')).version, '1.0.0');
});
