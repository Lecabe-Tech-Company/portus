// PORT-24 entrega 1, ordem de publicação: o hub MCP novo lê companyId nas tabelas de recursos, então ele espera o
// schema em vez de depender da saúde do plugway-api (que cai junto com o Redis). Este teste roda o comando real da
// imagem (o CMD do estágio mcp do Dockerfile) como processo: ele espera enquanto a migração da company não foi
// aplicada, sem abrir a porta, e atende logo depois dela. O gateway e a imagem em si não entram: ficam fora do teste.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1', 'Use o banco descartável');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DATABASE_URL, 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test');
const { prepare, until, root } = require('./support/company-schema.cjs');

function mcpCommand() {
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8').replace(/\r\n/g, '\n');
  const stage = dockerfile.slice(dockerfile.indexOf(' AS mcp\n')).split('\nFROM ')[0];
  const line = stage.split('\n').find((l) => l.startsWith('CMD '));
  assert.ok(line, 'o estágio mcp do Dockerfile deve ter um CMD');
  return JSON.parse(line.slice(4));
}

const freePort = () => new Promise((resolve) => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

test('hub espera o schema da company e atende depois da migração (simultâneo ao deploy, no processo real da imagem)', { timeout: 180000 }, async () => {
  const env = await prepare();
  const port = await freePort();
  const [command, ...args] = mcpCommand();
  const hub = spawn(command, args, {
    cwd: path.join(root, 'apps/mcp'),
    // Só o que o processo precisa para existir, mais os serviços descartáveis da prova: nenhum Redis, runner ou banco do ambiente chega ao hub.
    env: {
      ...Object.fromEntries(['PATH', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
      NODE_ENV: 'test', DATABASE_URL: env.url, PORT: String(port), SEMANTIC_SEARCH: 'off', REDIS_URL: 'redis://127.0.0.1:56379', RUNNER_URL: 'http://127.0.0.1:1',
      ENCRYPTION_KEY: randomBytes(32).toString('hex'), RUNNER_SHARED_SECRET: randomBytes(16).toString('hex'), APP_URL: 'http://127.0.0.1:' + port,
    },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  hub.stdout.on('data', (d) => (out += d));
  hub.stderr.on('data', (d) => (out += d));
  try {
    await until(() => out.includes('Aguardando o schema do banco'), 'o hub esperando o schema', 60000);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/mcp/health`, { signal: AbortSignal.timeout(2000) }), 'a porta do hub não pode abrir antes da migração');
    assert.ok(!out.includes('mcp listening'), 'o hub atendeu antes da migração');

    const migrated = await env.applyCompany().done;
    assert.equal(migrated.code, 0, migrated.out);

    await until(() => out.includes(`mcp listening on ${port}`), 'o hub atendendo depois da migração', 60000);
    const health = await fetch(`http://127.0.0.1:${port}/mcp/health`, { signal: AbortSignal.timeout(10000) });
    assert.ok([200, 503].includes(health.status), 'o hub responde a /mcp/health (503 só diz que o runner de teste não existe): ' + health.status);
  } finally {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(hub.pid), '/T', '/F'], { windowsHide: true });
    else hub.kill();
    await env.cleanup();
  }
});
