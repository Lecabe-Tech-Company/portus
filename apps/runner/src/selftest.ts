/**
 * Teste de escape do sandbox (SPEC §9.1, §12).
 * Uso no container do runner: `node apps/runner/dist/selftest.js`
 * Sai com código 0 só se todas as verificações passarem.
 */
import { lookup } from 'node:dns/promises';
import { mkdirSync, writeFileSync, chownSync, rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { spawnJailed, workDir, cgroupReady, INSTALL_ROOT, JAIL_DIAGNOSTIC_UID_MIN, LIMITS } from './jail';

const CGROUP_INFO = `mem=${LIMITS.memMb}MB pids=${LIMITS.pids} cpu=${LIMITS.cpuMsPerSec}ms/s`;

const MCP_PACKAGE = process.env.SELFTEST_MCP_PACKAGE ?? '@modelcontextprotocol/server-everything@2.1.0';
export const DEFAULT_DENY_TARGETS =
  'plugway-api:3001,plugway-mcp:3002,plugway-web:3000,gateway:80,postgres:5432,redis:6379,169.254.169.254:80,127.0.0.1:3003';

const DENY_TARGETS = (process.env.SELFTEST_DENY ?? DEFAULT_DENY_TARGETS)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

type Result = { name: string; pass: boolean; detail: string };
const results: Result[] = [];
const record = (name: string, pass: boolean, detail: string) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};

const SELFTEST_UID = JAIL_DIAGNOSTIC_UID_MIN + 1;
const OTHER_UID = JAIL_DIAGNOSTIC_UID_MIN + 2;
const NPX_UID = JAIL_DIAGNOSTIC_UID_MIN + 3;

/** Roda um script node dentro do jail e devolve stdout/código. */
function jailedNode(script: string, timeoutSec = 20): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawnJailed({
      installId: 'selftest',
      uid: SELFTEST_UID,
      command: '/usr/local/bin/node',
      args: ['-e', script],
      timeLimitSec: timeoutSec,
    });
    let out = '';
    let err = '';
    child.stdout!.on('data', (d) => (out += d));
    child.stderr!.on('data', (d) => (err += d));
    child.on('error', (e) => resolve({ code: -1, out: '', err: String(e) }));
    child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

async function resolveTargets() {
  const targets: { label: string; ip: string; port: number }[] = [];
  for (const t of DENY_TARGETS) {
    const [host, portStr] = t.split(':');
    try {
      const { address } = await lookup(host);
      targets.push({ label: t, ip: address, port: Number(portStr) });
    } catch {
      console.log(`SKIP  deny ${t}  (não resolve a partir do runner)`);
    }
  }
  for (const list of Object.values(networkInterfaces())) {
    for (const nic of list ?? []) {
      if (!nic.internal && nic.family === 'IPv4') {
        targets.push({ label: `self ${nic.address}:3003`, ip: nic.address, port: 3003 });
      }
    }
  }
  return targets;
}

function npxToolsList(): Promise<[boolean, string]> {
  return new Promise((resolve) => {
    const child = spawnJailed({
      installId: 'selftest-npx',
      uid: NPX_UID,
      command: '/usr/local/bin/npx',
      args: ['-y', MCP_PACKAGE, 'stdio'],
      timeLimitSec: 180,
    });
    let buf = '';
    let err = '';
    let settled = false;
    const finish = (pass: boolean, detail: string) => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      resolve([pass, detail]);
    };
    const send = (msg: object) => child.stdin!.write(JSON.stringify(msg) + '\n');
    child.stderr!.on('data', (d) => (err += d));
    child.stdout!.on('data', (d) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg: { id?: number; result?: { tools?: { name: string }[] } };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1) {
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
        } else if (msg.id === 2) {
          const tools = msg.result?.tools ?? [];
          finish(tools.length > 0, `${tools.length} tools: ${tools.slice(0, 5).map((t) => t.name).join(', ')}`);
        }
      }
    });
    child.on('error', (e) => finish(false, String(e)));
    child.on('close', (code) => finish(false, `saiu com ${code}: ${err.slice(-800)}`));
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'plugway-selftest', version: '0' },
      },
    });
  });
}

async function main() {
  console.log(`runner selftest — install root ${INSTALL_ROOT}`);

  // Outra instalação com um "segredo" em disco.
  const other = workDir('selftest-other');
  mkdirSync(other, { recursive: true, mode: 0o700 });
  writeFileSync(join(other, 'secret.txt'), 'nao-deveria-ler');
  chownSync(other, OTHER_UID, OTHER_UID);

  // 1. Rede interna bloqueada.
  for (const t of await resolveTargets()) {
    const r = await jailedNode(
      `const s=require('net').connect({host:'${t.ip}',port:${t.port},timeout:3000});` +
        `s.on('connect',()=>{console.log('CONNECTED');process.exit(0)});` +
        `s.on('timeout',()=>{console.log('TIMEOUT');process.exit(1)});` +
        `s.on('error',e=>{console.log(e.code);process.exit(1)});`,
    );
    record(`deny ${t.label}`, !r.out.includes('CONNECTED') && r.code !== -1, r.out || r.err);
  }

  // 2. Internet liberada (DNS + HTTPS).
  const net = await jailedNode(
    `fetch('https://registry.npmjs.org/-/ping',{signal:AbortSignal.timeout(10000)})` +
      `.then(r=>{console.log(r.status);process.exit(r.ok?0:1)})` +
      `.catch(e=>{console.log(String(e.cause?.code??e));process.exit(1)})`,
  );
  record('allow https registry.npmjs.org', net.code === 0, net.out || net.err);

  // 3. Env do runner não vaza.
  const env = await jailedNode(`console.log(Object.keys(process.env).sort().join(','))`);
  record('env isolado', env.out === 'HOME,PATH', env.out || env.err);

  // 4. FS de outra instalação inacessível.
  const fs1 = await jailedNode(
    `try{console.log(require('fs').readFileSync('${join(other, 'secret.txt')}','utf8'))}catch(e){console.log(e.code)}`,
  );
  record('fs outra instalação', fs1.code === 0 && !fs1.out.includes('nao-deveria-ler'), fs1.out || fs1.err);
  const fs2 = await jailedNode(
    `try{console.log(require('fs').readdirSync('${INSTALL_ROOT}').join(','))}catch(e){console.log(e.code)}`,
  );
  record('fs raiz de instalações', fs2.out === 'ENOENT', fs2.out || fs2.err);

  // 5. /usr somente leitura.
  const ro = await jailedNode(
    `try{require('fs').writeFileSync('/usr/x','1');console.log('WROTE')}catch(e){console.log(e.code)}`,
  );
  record('/usr somente leitura', ro.code === 0 && ro.out !== 'WROTE', ro.out || ro.err);

  // 6. Limites por processo (cgroup v2).
  record('cgroup v2 delegado', cgroupReady(), cgroupReady() ? CGROUP_INFO : 'ausente: limites desligados');
  if (cgroupReady()) {
    const mem = await jailedNode(
      `const a=[];for(let i=0;i<${Math.ceil((LIMITS.memMb * 4) / 16)};i++)a.push(Buffer.alloc(1<<24,1));console.log('SURVIVED')`,
      60,
    );
    record(`memória > ${LIMITS.memMb}MB é morta`, !mem.out.includes('SURVIVED'), `code=${mem.code} ${mem.out.slice(0, 80)}`);
    const pids = await jailedNode(
      `const cp=require('child_process');let ok=0,fail=0;` +
        `for(let i=0;i<${LIMITS.pids + 50};i++){try{const c=cp.spawn('/bin/sleep',['3']);c.on('error',()=>{});if(c.pid)ok++;else fail++}catch{fail++}}` +
        `setTimeout(()=>{console.log(ok+'/'+fail);process.exit(0)},500)`,
      30,
    );
    const [ok] = pids.out.split('/').map(Number);
    record(`PIDs limitados a ${LIMITS.pids}`, Number.isFinite(ok) && ok < LIMITS.pids, `spawned/failed=${pids.out || pids.err}`);
  }

  // 7. MCP stdio real via npx, com versão fixada.
  record(`npx ${MCP_PACKAGE} tools/list`, ...(await npxToolsList()));

  for (const id of ['selftest', 'selftest-other', 'selftest-npx']) {
    rmSync(workDir(id), { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
  process.exit(failed.length ? 1 : 0);
}

if (require.main === module) {
  void main();
}
