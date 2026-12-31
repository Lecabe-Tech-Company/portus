const assert = require('node:assert/strict');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { RunnerSandboxUnavailableError } = require('@plugway/shared');

test('RN-SBX-01: production refuses new and existing package installations without a delegated cgroup', (t) => {
  assert.equal(existsSync('/sys/fs/cgroup/jails/cgroup.subtree_control'), false, 'Run this test outside the runner container');
  const root = mkdtempSync(join(tmpdir(), 'plugway-runner-'));
  const envKeys = ['RUNNER_INSTALL_ROOT', 'RUNNER_JAIL_MEM_MB', 'RUNNER_JAIL_PIDS', 'RUNNER_JAIL_CPU_MS', 'NODE_ENV'];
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
  process.env.RUNNER_JAIL_MEM_MB = '320';
  process.env.RUNNER_JAIL_PIDS = '96';
  process.env.RUNNER_JAIL_CPU_MS = '450';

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
