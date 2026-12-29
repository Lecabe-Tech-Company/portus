// Banco de teste com as migrações anteriores à da company aplicadas, para cenários que trocam de versão com gente
// gravando. Cada chamada de prepare() cria um schema novo e cleanup() o apaga.
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { PrismaClient } = require('@prisma/client');

const baseUrl = 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';
const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'packages/core/prisma');
const COMPANY_MIGRATION = '20261228120000_company';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise((r) => (resolve = r)); return { promise, resolve }; };

async function until(read, what, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) assert.fail('não aconteceu a tempo: ' + what);
    await sleep(50);
  }
}

// Schema novo a cada cenário, com as migrações anteriores à da company aplicadas; a da company entra em applyCompany().
// client(appName) dá nome à sessão, para o teste achar no pg_stat_activity quem está esperando.
async function prepare() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugway-company-cutover-'));
  const schemaName = 'company_cutover_' + randomUUID().replaceAll('-', '');
  const url = baseUrl + '?schema=' + schemaName;
  const dir = path.join(temp, 'migrations');
  const clients = [];
  const client = (appName) => { const c = new PrismaClient({ datasourceUrl: appName ? url + '&application_name=' + appName : url }); clients.push(c); return c; };
  let admin;
  // O nome da sessão da migração a distingue de qualquer outro backend dormindo no mesmo banco.
  const migrationApp = 'cutover_' + schemaName.slice(-12);
  const children = new Set();
  // O deploy é assíncrono: o processo de teste precisa seguir vivo para as transações antigas continuarem.
  const deploy = (appName) => {
    const child = spawn(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', path.join(temp, 'schema.prisma')], {
      cwd: root, env: { ...process.env, DATABASE_URL: appName ? url + '&application_name=' + appName : url }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    children.add(child);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const done = once(child, 'close').then(([code]) => { children.delete(child); return { code, out }; });
    return { child, done };
  };
  // Primeiro os processos terminam, depois o banco e os arquivos descartáveis saem; vale também quando o preparo falha.
  const cleanup = async () => {
    const running = [...children];
    for (const c of running) c.kill();
    for (const c of running) if (c.exitCode === null && c.signalCode === null) await once(c, 'close').catch(() => {});
    await admin?.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    for (const c of clients) await c.$disconnect().catch(() => {});
    fs.rmSync(temp, { recursive: true, force: true });
  };
  try {
    fs.mkdirSync(dir);
    fs.copyFileSync(path.join(source, 'schema.prisma'), path.join(temp, 'schema.prisma'));
    fs.copyFileSync(path.join(source, 'migrations/migration_lock.toml'), path.join(dir, 'migration_lock.toml'));
    const all = fs.readdirSync(path.join(source, 'migrations')).filter((n) => /^\d/.test(n)).sort();
    assert.ok(all.includes(COMPANY_MIGRATION));
    for (const name of all.filter((n) => n < COMPANY_MIGRATION)) fs.cpSync(path.join(source, 'migrations', name), path.join(dir, name), { recursive: true });
    admin = client();
    const first = await deploy().done;
    assert.equal(first.code, 0, 'migrações anteriores: ' + first.out);
  } catch (e) {
    await cleanup();
    throw e;
  }
  return {
    url, admin, client, migrationApp, cleanup,
    applyCompany: () => {
      fs.cpSync(path.join(source, 'migrations', COMPANY_MIGRATION), path.join(dir, COMPANY_MIGRATION), { recursive: true });
      return deploy(migrationApp);
    },
  };
}

module.exports = { prepare, until, sleep, deferred, root };
