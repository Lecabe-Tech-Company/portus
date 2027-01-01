/**
 * Teste de escape do sandbox (SPEC §9.1, §12).
 * Uso no container do runner: `node apps/runner/dist/selftest.js`
 * Sai com código 0 só se todas as verificações passarem.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { lookup } from 'node:dns/promises';
import { readFileSync, readdirSync, rmdirSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { constants, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { spawnJailed, jailArgs, workDir, cgroupReady, processCgroup, INSTALL_ROOT, JAIL_DIAGNOSTIC_UID_MIN, LIMITS, NSJAIL_BIN, type JailSpec } from './jail';

const CGROUP_INFO = `mem=${LIMITS.memMb}MB pids=${LIMITS.pids} cpu=${LIMITS.cpuMsPerSec}ms/s`;

export const DEFAULT_DENY_TARGETS =
  'plugway-api:3001,plugway-mcp:3002,plugway-web:3000,gateway:80,postgres:5432,redis:6379,169.254.169.254:80,127.0.0.1:3003';

const parseTargets = (list: string) => list.split(',').map((s) => s.trim()).filter(Boolean);

/** Alvos que o runner alcança em qualquer instalação. Os outros dependem do servidor: SELFTEST_REQUIRE reprova se algum não responder. */
const REQUIRED_TARGETS = ['plugway-mcp:3002', '127.0.0.1:3003', ...parseTargets(process.env.SELFTEST_REQUIRE ?? '')];

const DENY_TARGETS = new Set([...REQUIRED_TARGETS, ...parseTargets(process.env.SELFTEST_DENY ?? DEFAULT_DENY_TARGETS)]);

type Result = { name: string; pass: boolean; detail: string };
const results: Result[] = [];
const record = (name: string, pass: boolean, detail: string) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};

type Installation = Pick<JailSpec, 'installId' | 'uid' | 'env'>;
const SELF: Installation = { installId: 'selftest', uid: JAIL_DIAGNOSTIC_UID_MIN + 1 };
const NEIGHBOR: Installation = { installId: 'selftest-other', uid: JAIL_DIAGNOSTIC_UID_MIN + 2 };
const PACKAGE: Installation = { installId: 'selftest-mcp', uid: JAIL_DIAGNOSTIC_UID_MIN + 3 };

const NODE = ['/usr/local/bin/node', '-e'];
const PYTHON = ['/usr/bin/python3', '-c'];

const SECRET = 'segredo-da-vizinha';
const SHM_KEY = 0x504c57;
/** Abaixo da faixa sorteada pelo kernel: o DNS do Docker já ocupa uma porta UDP dela no contêiner. */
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
        return s.connect_ex(address) == 0
def can_signal(process):
    try: os.kill(int(process[6:]), 0)
    except OSError: return False
    return True
def stack_has_secret(process):
    try:
        with open(process + '/maps') as maps, open(process + '/mem', 'rb', 0) as memory:
            start, end = [int(edge, 16) for line in maps if '[stack]' in line for edge in line.split()[0].split('-')]
            memory.seek(start)
            return secret in memory.read(end - start)
    except (OSError, ValueError): return False
def shared_memory_has_secret():
    libc = ctypes.CDLL(None); libc.shmat.restype = ctypes.c_void_p
    segment = libc.shmget(${SHM_KEY}, 4096, 0)
    return segment != -1 and secret in ctypes.string_at(libc.shmat(segment, None, 0o10000), 4096)
others = [p for p in glob.glob('/proc/[0-9]*') if p != '/proc/%d' % os.getpid()]
files = ['/work/secret.txt', '${INSTALL_ROOT}/${NEIGHBOR.installId}/secret.txt'] + [p + '/root/work/secret.txt' for p in others]
print(json.dumps({
    'arquivo': any(map(has_secret, files)),
    'processo': any(has_secret(p + '/cmdline') for p in others),
    'sinais': any(map(can_signal, others)),
    'ambiente do processo': any(has_secret(p + '/environ') for p in others),
    'memória do processo': any(map(stack_has_secret, others)),
    'memória compartilhada': shared_memory_has_secret(),
    'socket abstrato': connects(socket.AF_UNIX, '\\0plugway-selftest'),
    'porta local': connects(socket.AF_INET, ('127.0.0.1', ${PORT})),
}))`;

/** Abre cada recurso, prova de dentro da própria instalação que ele é alcançável e fica ativa. O prctl libera a leitura da memória no Yama. */
const NEIGHBOR_SCRIPT = `
import ctypes, signal, socket, subprocess, sys
with open('/work/secret.txt', 'w') as f: f.write('${SECRET}')
unix = socket.socket(socket.AF_UNIX); unix.bind('\\0plugway-selftest'); unix.listen()
tcp = socket.create_server(('0.0.0.0', ${PORT}))
libc = ctypes.CDLL(None); libc.shmat.restype = ctypes.c_void_p; libc.prctl(0x59616d61, ctypes.c_ulong(-1))
ctypes.memmove(libc.shmat(libc.shmget(${SHM_KEY}, 4096, 0o1666), None, 0), b'${SECRET}', ${SECRET.length})
subprocess.run([sys.executable, '-c', sys.argv[1]], env={}, check=True)
signal.pause()`;

/** Gateway que o pasta anuncia ao processo (entrypoint.sh). Sem --no-map-gw, ele leva ao loopback do contêiner. */
const PASTA_GATEWAY = '10.255.255.1';

/** Fala com o eco do runner em cada endereço, por TCP e por UDP. */
const TALK_TO_ECHO = `
import json, socket, sys
def answers(kind, host):
    with socket.socket(socket.AF_INET, kind) as s:
        s.settimeout(1)
        try: s.connect((host, int(sys.argv[1]))); s.send(b'eco'); return s.recv(3) == b'eco'
        except OSError: return False
kinds = {'TCP': socket.SOCK_STREAM, 'UDP': socket.SOCK_DGRAM}
print(json.dumps({name: {host: answers(kind, host) for host in sys.argv[2:]} for name, kind in kinds.items()}))`;

/** Números x86-64. */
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

/** Roda um script dentro do jail e devolve stdout/código. */
const run = (installation: Installation, [command, ...args]: string[], timeLimitSec = 20) =>
  collect(spawnJailed({ ...installation, command, args, timeLimitSec }));

async function collect(child: ChildProcess): Promise<{ code: number | null; out: string; err: string }> {
  let out = '';
  let err = '';
  child.stdout!.on('data', (d) => (out += d));
  child.stderr!.on('data', (d) => (err += d));
  const [code] = await once(child, 'close');
  return { code, out: out.trim(), err: err.trim() };
}

const jailedNode = (script: string, timeoutSec?: number) => run(SELF, [...NODE, script], timeoutSec);

/** Lê o JSON impresso por um script; vazio se ele falhou antes de imprimir. */
const parseReport = <T>(text: string): Record<string, T> => JSON.parse(text || '{}');

async function runnerReaches(host: string, port: number): Promise<boolean> {
  const socket = connect({ host, port });
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}

async function resolveTargets() {
  const targets: { target: string; label: string; ip: string; port: number }[] = [];
  for (const target of DENY_TARGETS) {
    const [, host, port] = /^\[?(.+?)\]?:(\d+)$/.exec(target) ?? [];
    try {
      for (const { address } of await lookup(host, { all: true })) targets.push({ target, label: `${target} (${address})`, ip: address, port: Number(port) });
    } catch {
      console.log(`SKIP  deny ${target}  (não verificado: o nome não resolve a partir do runner)`);
    }
  }
  for (const list of Object.values(networkInterfaces())) {
    for (const nic of list ?? []) {
      if (!nic.internal && !nic.scopeid) targets.push({ target: 'self', label: `self ${nic.address}:3003`, ip: nic.address, port: 3003 });
    }
  }
  return targets;
}

async function checkInternalNetwork() {
  const reached = new Set<string>();
  for (const t of await resolveTargets()) {
    if (!(await runnerReaches(t.ip, t.port))) {
      console.log(`SKIP  deny ${t.label}  (não verificado: nem o runner alcança)`);
      continue;
    }
    reached.add(t.target);
    const r = await jailedNode(
      `const s=require('net').connect({host:'${t.ip}',port:${t.port},timeout:3000});` +
        `s.on('connect',()=>{console.log('CONNECTED');process.exit(0)});` +
        `s.on('timeout',()=>{console.log('TIMEOUT');process.exit(1)});` +
        `s.on('error',e=>{console.log(e.code);process.exit(1)});`,
    );
    // Um alvo que caiu durante a tentativa não prova o bloqueio.
    const after = await runnerReaches(t.ip, t.port);
    record(`deny ${t.label}`, r.code === 1 && r.out !== '' && after, `${r.out || r.err}; runner alcança depois=${after}`);
  }
  for (const target of REQUIRED_TARGETS) record(`controle ${target}`, reached.has(target), `o runner alcança=${reached.has(target)}`);

  // Lê as interfaces e rotas do processo: uma conexão externa também falharia em um servidor sem IPv6.
  const v6 = await run(SELF, ['/usr/bin/cat', '/proc/net/if_inet6', '/proc/net/ipv6_route']);
  const usable = v6.out.split('\n').filter((line) => line && !line.endsWith(' lo'));
  // As duas leituras precisam terminar. Sem IPv6 no kernel, os dois arquivos não existem.
  const complete = v6.code === 0 || v6.err.match(/No such file/g)?.length === 2;
  record('IPv6 desligado', usable.length === 0 && complete, usable.join('; ') || v6.err || 'só loopback');
}

/** Um eco do runner em todos os endereços do contêiner: a instalação não chega a ele por nenhum, nem pelo gateway do pasta. */
async function checkRunnerEcho() {
  let arrivals = 0;
  const tcp = createServer((socket) => {
    arrivals++;
    socket.on('error', () => {}).pipe(socket);
  }).listen(PORT, '0.0.0.0');
  await once(tcp, 'listening');
  const udp = createSocket('udp4', (message, from) => {
    arrivals++;
    udp.send(message, from.port, from.address);
  }).bind(PORT, '0.0.0.0');
  await once(udp, 'listening');

  const hosts = Object.values(networkInterfaces()).flatMap((list) => list ?? []).filter((nic) => nic.family === 'IPv4').map((nic) => nic.address);
  const talk = [...PYTHON, TALK_TO_ECHO, String(PORT)];
  const control = parseReport<Record<string, boolean>>((await promisify(execFile)(talk[0], [...talk.slice(1), ...hosts])).stdout);
  arrivals = 0;
  const attempt = await run(SELF, [...talk, PASTA_GATEWAY, ...hosts], 60);
  const reached = parseReport<Record<string, boolean>>(attempt.out);
  for (const protocol of ['TCP', 'UDP']) {
    const answered = hosts.length > 1 && hosts.every((host) => control[protocol]?.[host] === true);
    const blocked = [PASTA_GATEWAY, ...hosts].every((host) => reached[protocol]?.[host] === false);
    record(`deny eco do runner por ${protocol}`, answered && blocked && arrivals === 0, `runner ${JSON.stringify(control[protocol])}, instalação ${JSON.stringify(reached[protocol]) ?? attempt.err}; chegadas=${arrivals}`);
  }
  tcp.close();
  udp.close();
}

/** Nomes dos processos da instalação: os do pacote, pelo gid, e o nsjail e o pasta, que trazem o gid no ambiente antes de assumi-lo. */
function installationProcesses({ uid }: Installation): string[] {
  return readdirSync('/proc').flatMap((entry) => {
    try {
      const status = readFileSync(`/proc/${entry}/status`, 'utf8');
      const owned = status.includes(`\nGid:\t${uid}\t`) || readFileSync(`/proc/${entry}/environ`, 'utf8').includes(`PLUGWAY_JAIL_GID=${uid}\0`);
      return owned ? [/^Name:\t(.*)$/m.exec(status)![1]] : [];
    } catch {
      return [];
    }
  });
}

async function checkNeighbor() {
  const args = [PYTHON[1], NEIGHBOR_SCRIPT, REACH_NEIGHBOR, SECRET];
  const neighbor = spawnJailed({ ...NEIGHBOR, command: PYTHON[0], args, env: { SELFTEST_SECRET: SECRET }, timeLimitSec: 60 });
  const closed = once(neighbor, 'close');
  let err = '';
  neighbor.stderr!.on('data', (d) => (err += d));
  const [control] = await Promise.race([once(neighbor.stdout!, 'data'), closed.then(() => [''])]);
  const own = parseReport<boolean>(String(control));
  const attempt = await run(SELF, [...PYTHON, REACH_NEIGHBOR]);
  const reached = parseReport<boolean>(attempt.out);
  for (const resource of ['arquivo', 'processo', 'sinais', 'ambiente do processo', 'memória do processo', 'memória compartilhada', 'socket abstrato', 'porta local']) {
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

  // O mesmo processo sem o filtro: o servidor também pode recusar uma operação, e só a diferença mostra o que é do filtro.
  const unfiltered = jailArgs({ ...SELF, command: PYTHON[0], args: [PYTHON[1], DENIED_SYSCALLS], timeLimitSec: 20 });
  unfiltered.splice(unfiltered.indexOf('--seccomp_string'), 2);
  const calls = [await run(SELF, [...PYTHON, DENIED_SYSCALLS]), await collect(spawn(NSJAIL_BIN, unfiltered, { env: {} }))];
  const [filtered, bare] = calls.map(({ out }) => parseReport<number>(out));
  const names = Object.keys(bare);
  const denied = names.filter((name) => filtered[name] === constants.errno[name === 'clone3' ? 'ENOSYS' : 'EPERM']);
  const unclear = denied.filter((name) => filtered[name] === bare[name]);
  for (const name of unclear) console.log(`SKIP  operação ${name}  (inconclusivo: sem o filtro, o erro é o mesmo)`);
  record(
    'operações negadas pelo filtro',
    denied.length === names.length && unclear.length < names.length,
    `${denied.length - unclear.length}/${names.length} atribuídas ao filtro; ${calls.map(({ out, err }) => out || err).join(' sem o filtro ')}`,
  );
}

/** Lê o teto e o contador no cgroup da instalação, com o processo ainda vivo: só eles provam quem aplicou o limite, e em que valor. */
async function checkLimit(name: string, script: string, effect: RegExp, resource: 'memory' | 'pids', counter: string, expected: number) {
  const child = spawnJailed({ ...SELF, command: NODE[0], args: [NODE[1], script], timeLimitSec: 60 });
  const closed = once(child, 'close');
  const [out] = await Promise.race([once(child.stdout!, 'data'), closed]);
  const group = child.exitCode === null && child.signalCode === null ? processCgroup(child.pid!) : undefined;
  const read = (file: string) => (group ? readFileSync(join(group, `${resource}.${file}`), 'utf8') : '');
  const count = Number(new RegExp(`^${counter} (\\d+)`, 'm').exec(read('events'))?.[1] ?? 0);
  const max = Number(read('max'));
  await closed;
  record(name, effect.test(String(out)) && count > 0 && max === expected, `${String(out).trim()}; ${resource}.events ${counter}=${count}; ${resource}.max=${max}`);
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
    const { isError, content } = await client.callTool({ name: tool, arguments: args });
    const answer = JSON.stringify(content);
    const listed = tools.some((t) => t.name === tool);
    record(name, listed && !isError && answer.includes(expected), `${tools.length} tools; ${tool}: erro=${isError ?? false} ${answer.slice(0, 160)}`);
  } catch (e) {
    record(name, false, `${e} ${err.slice(-800)}`);
  } finally {
    await client.close();
  }
}

async function main() {
  console.log(`runner selftest — install root ${INSTALL_ROOT}`);

  await checkInternalNetwork();
  await checkRunnerEcho();

  const net = await jailedNode(
    `fetch('https://registry.npmjs.org/-/ping',{signal:AbortSignal.timeout(10000)})` +
      `.then(r=>{console.log(r.status);process.exit(r.ok?0:1)})` +
      `.catch(e=>{console.log(String(e.cause?.code??e));process.exit(1)})`,
  );
  record('allow https registry.npmjs.org', net.code === 0, net.out || net.err);

  const env = await jailedNode(`console.log(Object.keys(process.env).sort().join(','))`);
  record('env isolado', env.out === 'HOME,PATH', env.out || env.err);

  // Nomes que o interpretador da espera pela rede também usa: nenhum pode alterá-la nem se perder.
  const config = { tries: '500', PWD: '/configurado', PATH: '/configurado' };
  const kept = await run({ ...SELF, env: config }, [...NODE, `const {tries,PWD,PATH}=process.env;console.log(JSON.stringify({tries,PWD,PATH}))`]);
  record('configuração intacta', kept.out === JSON.stringify(config), kept.out || kept.err);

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
    const allocate = `const a=[];for(let i=0;i<${Math.ceil((LIMITS.memMb * 4) / 16)};i++)a.push(Buffer.alloc(1<<24,1))`;
    await checkLimit(
      `memória > ${LIMITS.memMb}MB é morta`,
      `console.log(require('child_process').spawnSync(process.execPath,['-e','${allocate}']).signal);setTimeout(()=>{},1000)`,
      /^SIGKILL/, 'memory', 'oom_kill', LIMITS.memMb * 1024 * 1024,
    );
    await checkLimit(
      `PIDs limitados a ${LIMITS.pids}`,
      `const cp=require('child_process');let ok=0,fail=0;` +
        `for(let i=0;i<${LIMITS.pids + 50};i++){try{const c=cp.spawn('/bin/sleep',['3']);c.on('error',()=>{});if(c.pid)ok++;else fail++}catch{fail++}}` +
        `setTimeout(()=>{console.log(ok+'/'+fail);setTimeout(process.exit,1000)},500)`,
      /^[1-9]\d*\/[1-9]/, 'pids', 'max', LIMITS.pids,
    );
  }

  await checkMcp(
    'MCP Node: @modelcontextprotocol/server-everything@2.1.0',
    ['/usr/local/bin/npx', '-y', '@modelcontextprotocol/server-everything@2.1.0', 'stdio'],
    'echo', { message: 'plugway' }, 'Echo: plugway',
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
