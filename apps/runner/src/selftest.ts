/**
 * Teste de escape do sandbox (SPEC §9.1, §12).
 * Uso no container do runner: `node apps/runner/dist/selftest.js`
 * Sai com código 0 só se todas as verificações passarem.
 */
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { lookup } from 'node:dns/promises';
import { readFileSync, readdirSync, rmdirSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { spawnJailed, jailArgs, workDir, cgroupReady, INSTALL_ROOT, JAIL_DIAGNOSTIC_UID_MIN, LIMITS, NSJAIL_BIN, type JailSpec } from './jail';

const CGROUP_INFO = `mem=${LIMITS.memMb}MB pids=${LIMITS.pids} cpu=${LIMITS.cpuMsPerSec}ms/s`;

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

type Installation = Pick<JailSpec, 'installId' | 'uid'>;
const SELF: Installation = { installId: 'selftest', uid: JAIL_DIAGNOSTIC_UID_MIN + 1 };
const NEIGHBOR: Installation = { installId: 'selftest-other', uid: JAIL_DIAGNOSTIC_UID_MIN + 2 };
const PACKAGE: Installation = { installId: 'selftest-mcp', uid: JAIL_DIAGNOSTIC_UID_MIN + 3 };

const NODE = ['/usr/local/bin/node', '-e'];
const PYTHON = ['/usr/bin/python3', '-c'];

const SECRET = 'segredo-da-vizinha';
const SHM_KEY = 0x504c57;
const PORT = 4100;

/** Tenta alcançar cada recurso da instalação vizinha. O segredo vai partido para não casar com o próprio script. */
const REACH_NEIGHBOR = `
import ctypes, glob, json, os, socket
secret = b'segredo-' + b'da-vizinha'
def has_secret(path):
    try:
        with open(path, 'rb') as f: return secret in f.read()
    except OSError: return False
def connects(family, address):
    with socket.socket(family) as s:
        s.settimeout(3)
        try: s.connect(address)
        except OSError: return False
        return True
others = [p for p in glob.glob('/proc/[0-9]*') if p != '/proc/%d' % os.getpid()]
files = ['/work/secret.txt', '${INSTALL_ROOT}/${NEIGHBOR.installId}/secret.txt'] + [p + '/root/work/secret.txt' for p in others]
print(json.dumps({
    'arquivo': any(map(has_secret, files)),
    'processo': any(has_secret(p + '/cmdline') for p in others),
    'memória do processo': any(has_secret(p + '/environ') for p in others),
    'memória compartilhada': ctypes.CDLL(None).shmget(${SHM_KEY}, 4096, 0) != -1,
    'socket abstrato': connects(socket.AF_UNIX, '\\0plugway-selftest'),
    'porta local': connects(socket.AF_INET, ('127.0.0.1', ${PORT})),
}))`;

/** Abre cada recurso, prova de dentro da própria instalação que ele é alcançável e fica ativa. */
const NEIGHBOR_SCRIPT = `
import ctypes, signal, socket, subprocess, sys
with open('/work/secret.txt', 'w') as f: f.write('${SECRET}')
unix = socket.socket(socket.AF_UNIX); unix.bind('\\0plugway-selftest'); unix.listen()
tcp = socket.create_server(('0.0.0.0', ${PORT}))
ctypes.CDLL(None).shmget(${SHM_KEY}, 4096, 0o1666)
subprocess.run([sys.executable, '-c', sys.argv[1]], env={}, check=True)
signal.pause()`;

/** Números x86-64. Sem o filtro, estas chamadas dão outro resultado mesmo a um processo sem privilégio. */
const DENIED_SYSCALLS = `
import ctypes, json, socket
libc = ctypes.CDLL(None, use_errno=True)
def call(*args):
    ctypes.set_errno(0)
    libc.syscall(*[ctypes.c_long(a) for a in args])
    return ctypes.get_errno()
print(json.dumps({
    'mount': call(165, 0, 0, 0, 0, 0), 'unshare': call(272, 0x10000000), 'ptrace': call(101, 0, 0, 0, 0),
    'process_vm_readv': call(310, 1, 0, 0, 0, 0, 0), 'bpf': call(321, 0, 0, 0), 'keyctl': call(250, 0, 0, 0, 0, 0),
    'io_uring_setup': call(425, 0, 0), 'AF_ALG': call(41, socket.AF_ALG, 5, 0), 'AF_VSOCK': call(41, 40, 1, 0),
    'x32': call(0x40000000 + 39), 'clone3': call(435, 0, 0),
}))`;
const EPERM = 1;
const ENOSYS = 38;

function start(installation: Installation, [command, ...args]: string[], timeLimitSec: number): ChildProcess {
  return spawnJailed({ ...installation, command, args, timeLimitSec });
}

/** Roda um script dentro do jail e devolve stdout/código. */
async function run(installation: Installation, command: string[], timeoutSec = 20): Promise<{ code: number | null; out: string; err: string }> {
  const child = start(installation, command, timeoutSec);
  let out = '';
  let err = '';
  child.stdout!.on('data', (d) => (out += d));
  child.stderr!.on('data', (d) => (err += d));
  const [code] = await once(child, 'close');
  return { code, out: out.trim(), err: err.trim() };
}

const jailedNode = (script: string, timeoutSec?: number) => run(SELF, [...NODE, script], timeoutSec);

function parseReport<T>(text: string): Record<string, T> {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function runnerReaches(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 3000 });
    const finish = (reached: boolean) => {
      socket.destroy();
      resolve(reached);
    };
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false));
    socket.on('error', () => finish(false));
  });
}

async function resolveTargets() {
  const targets: { label: string; ip: string; port: number }[] = [];
  for (const target of DENY_TARGETS) {
    const [, host, port] = /^\[?(.+?)\]?:(\d+)$/.exec(target) ?? [];
    try {
      for (const { address } of await lookup(host, { all: true })) targets.push({ label: `${target} (${address})`, ip: address, port: Number(port) });
    } catch {
      console.log(`SKIP  deny ${target}  (não resolve a partir do runner)`);
    }
  }
  for (const list of Object.values(networkInterfaces())) {
    for (const nic of list ?? []) {
      if (!nic.internal && !nic.scopeid) targets.push({ label: `self ${nic.address}:3003`, ip: nic.address, port: 3003 });
    }
  }
  return targets;
}

async function checkInternalNetwork() {
  let reachable = 0;
  for (const t of await resolveTargets()) {
    const control = await runnerReaches(t.ip, t.port);
    if (control) reachable++;
    const r = await jailedNode(
      `const s=require('net').connect({host:'${t.ip}',port:${t.port},timeout:3000});` +
        `s.on('connect',()=>{console.log('CONNECTED');process.exit(0)});` +
        `s.on('timeout',()=>{console.log('TIMEOUT');process.exit(1)});` +
        `s.on('error',e=>{console.log(e.code);process.exit(1)});`,
    );
    // Um alvo que caiu durante a tentativa não prova o bloqueio.
    const stillReached = control && (await runnerReaches(t.ip, t.port));
    record(
      `deny ${t.label}`,
      r.code === 1 && r.out !== '' && stillReached === control,
      `${r.out || r.err}; runner ${control ? `alcança antes${stillReached ? ' e depois' : ', mas não depois'}` : 'não alcança'}`,
    );
  }
  record('controle da rede interna', reachable > 0, `o runner alcança ${reachable} dos alvos`);

  const v6 = await jailedNode(
    `require('net').connect({host:'2606:4700:4700::1111',port:443}).on('connect',()=>{console.log('CONNECTED');process.exit()}).on('error',e=>console.log(e.code))`,
  );
  record('IPv6 desligado', v6.out === 'ENETUNREACH', v6.out || v6.err);
}

/** Nomes dos processos com o gid da instalação: os do pacote e o pasta dele. */
function installationProcesses({ uid }: Installation): string[] {
  return readdirSync('/proc').filter((entry) => /^\d+$/.test(entry)).flatMap((pid) => {
    try {
      const status = readFileSync(`/proc/${pid}/status`, 'utf8');
      return new RegExp(`^Gid:\\t${uid}\\t`, 'm').test(status) ? [/^Name:\t(.*)$/m.exec(status)![1]] : [];
    } catch {
      return [];
    }
  });
}

async function checkNeighbor() {
  const neighbor = spawnJailed({
    ...NEIGHBOR,
    command: PYTHON[0],
    args: [PYTHON[1], NEIGHBOR_SCRIPT, REACH_NEIGHBOR, SECRET],
    env: { SELFTEST_SECRET: SECRET },
    timeLimitSec: 60,
  });
  const closed = once(neighbor, 'close');
  let err = '';
  neighbor.stderr!.on('data', (d) => (err += d));
  const [control] = await Promise.race([once(neighbor.stdout!, 'data'), closed.then(() => [''])]);
  const own = parseReport<boolean>(String(control));
  const attempt = await run(SELF, [...PYTHON, REACH_NEIGHBOR]);
  const reached = parseReport<boolean>(attempt.out);
  for (const resource of ['arquivo', 'processo', 'memória do processo', 'memória compartilhada', 'socket abstrato', 'porta local']) {
    record(
      `vizinha: ${resource}`,
      own[resource] === true && reached[resource] === false,
      `dona ${own[resource] ?? err.slice(-200)}, outra instalação ${reached[resource] ?? attempt.err.slice(-200)}`,
    );
  }

  const before = installationProcesses(NEIGHBOR);
  neighbor.kill('SIGKILL');
  await closed;
  const deadline = Date.now() + 5000;
  while (installationProcesses(NEIGHBOR).length > 0 && Date.now() < deadline) await sleep(100);
  const after = installationProcesses(NEIGHBOR);
  record(
    'nada resta após encerrar',
    before.length > 1 && before.some((name) => name.startsWith('pasta')) && after.length === 0,
    `antes=${before.join(',')} depois=${after.join(',') || 'nenhum'}`,
  );
}

async function checkSyscalls() {
  const status = await run(SELF, ['/usr/bin/grep', '-E', '^(CapEff|CapBnd|NoNewPrivs|Seccomp):', '/proc/self/status']);
  const fields = Object.fromEntries(status.out.split('\n').map((line) => line.split(':\t')));
  record('sem privilégios e com filtro', Number(`0x${fields.CapEff}`) === 0 && fields.NoNewPrivs === '1' && fields.Seccomp === '2', status.out.replace(/\s+/g, ' ') || status.err);

  const calls = await run(SELF, [...PYTHON, DENIED_SYSCALLS]);
  const errnos = Object.entries(parseReport<number>(calls.out));
  const allowed = errnos.filter(([name, errno]) => errno !== (name === 'clone3' ? ENOSYS : EPERM));
  record('operações negadas', errnos.length === 11 && allowed.length === 0, calls.out || calls.err);
}

/** Conecta pelo mesmo transporte do pool, lista as ferramentas e chama uma. */
async function checkMcp(name: string, command: string[], tool: string, args: Record<string, string>, expected: string) {
  const [bin, ...rest] = command;
  const transport = new StdioClientTransport({
    command: NSJAIL_BIN,
    args: jailArgs({ ...PACKAGE, command: bin, args: rest, timeLimitSec: 180 }),
    stderr: 'pipe',
  });
  let err = '';
  transport.stderr?.on('data', (d) => (err += d));
  const client = new Client({ name: 'plugway-selftest', version: '0' });
  try {
    await client.connect(transport, { timeout: 180_000 });
    const { tools } = await client.listTools();
    const answer = JSON.stringify(await client.callTool({ name: tool, arguments: args }));
    record(name, tools.length > 0 && answer.includes(expected), `${tools.length} tools; ${tool}: ${answer.slice(0, 160)}`);
  } catch (e) {
    record(name, false, `${e} ${err.slice(-800)}`);
  } finally {
    await client.close();
  }
}

async function main() {
  console.log(`runner selftest — install root ${INSTALL_ROOT}`);

  await checkInternalNetwork();

  const net = await jailedNode(
    `fetch('https://registry.npmjs.org/-/ping',{signal:AbortSignal.timeout(10000)})` +
      `.then(r=>{console.log(r.status);process.exit(r.ok?0:1)})` +
      `.catch(e=>{console.log(String(e.cause?.code??e));process.exit(1)})`,
  );
  record('allow https registry.npmjs.org', net.code === 0, net.out || net.err);

  const env = await jailedNode(`console.log(Object.keys(process.env).sort().join(','))`);
  record('env isolado', env.out === 'HOME,PATH', env.out || env.err);

  await checkNeighbor();
  const root = await jailedNode(
    `try{console.log(require('fs').readdirSync('${INSTALL_ROOT}').join(','))}catch(e){console.log(e.code)}`,
  );
  record('fs raiz de instalações', root.out === 'ENOENT', root.out || root.err);

  const ro = await jailedNode(
    `try{require('fs').writeFileSync('/usr/x','1');console.log('WROTE')}catch(e){console.log(e.code)}`,
  );
  record('/usr somente leitura', ro.out === 'EROFS', ro.out || ro.err);

  await checkSyscalls();

  record('cgroup v2 delegado', cgroupReady(), cgroupReady() ? CGROUP_INFO : 'ausente: limites desligados');
  if (cgroupReady()) {
    const mem = await jailedNode(
      `const a=[];for(let i=0;i<${Math.ceil((LIMITS.memMb * 4) / 16)};i++)a.push(Buffer.alloc(1<<24,1));console.log('SURVIVED')`,
      60,
    );
    record(`memória > ${LIMITS.memMb}MB é morta`, mem.code === 137, `code=${mem.code} ${mem.out.slice(0, 80)}`);
    const pids = await jailedNode(
      `const cp=require('child_process');let ok=0,fail=0;` +
        `for(let i=0;i<${LIMITS.pids + 50};i++){try{const c=cp.spawn('/bin/sleep',['3']);c.on('error',()=>{});if(c.pid)ok++;else fail++}catch{fail++}}` +
        `setTimeout(()=>{console.log(ok+'/'+fail);process.exit(0)},500)`,
      30,
    );
    const [ok] = pids.out.split('/').map(Number);
    record(`PIDs limitados a ${LIMITS.pids}`, ok > 0 && ok < LIMITS.pids, `spawned/failed=${pids.out || pids.err}`);
  }

  await checkMcp(
    'MCP Node: @modelcontextprotocol/server-everything@2.1.0',
    ['/usr/local/bin/npx', '-y', '@modelcontextprotocol/server-everything@2.1.0', 'stdio'],
    'echo', { message: 'plugway' }, 'plugway',
  );
  await checkMcp(
    'MCP Python: mcp-server-time@2026.8.18',
    ['/usr/local/bin/uvx', '--from', 'mcp-server-time@2026.8.18', 'mcp-server-time'],
    'get_current_time', { timezone: 'America/Sao_Paulo' }, '-03:00',
  );

  for (const installation of [SELF, NEIGHBOR, PACKAGE]) {
    // Só a própria instalação consegue apagar o conteúdo: o runner não tem DAC_OVERRIDE.
    await run(installation, ['/usr/bin/find', '/work', '-mindepth', '1', '-delete'], 60);
    rmdirSync(workDir(installation.installId));
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
  process.exit(failed.length ? 1 : 0);
}

if (require.main === module) {
  void main();
}
