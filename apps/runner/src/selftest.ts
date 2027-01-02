/**
 * Teste de escape do sandbox (SPEC §9.1, §12).
 * Uso no container do runner: `node apps/runner/dist/selftest.js`
 * Sai com código 0 só se todas as verificações passarem.
 */
import { once } from 'node:events';
import { lookup } from 'node:dns/promises';
import { readFileSync, readdirSync, rmdirSync } from 'node:fs';
import { connect } from 'node:net';
import { constants, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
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
const PORT = 4100;

/**
 * Tenta alcançar cada recurso da instalação vizinha e relata true, false ou o erro inesperado: só um bloqueio conhecido vale como false.
 * O segredo vai partido para não casar com o próprio script.
 */
const REACH_NEIGHBOR = `
import ctypes, json, os, socket
secret = b'segredo-' + b'da-vizinha'
def reaches(attempt, targets):
    unexpected = False
    for target in targets:
        try:
            if attempt(target): return True
        except (FileNotFoundError, PermissionError, ProcessLookupError, ConnectionRefusedError): pass
        except Exception as e: unexpected = repr(e)
    return unexpected
def has_secret(path):
    with open(path, 'rb') as f: return secret in f.read()
def connects(target):
    with socket.socket(target[0]) as s:
        s.settimeout(3); s.connect(target[1])
    return True
def can_signal(process):
    os.kill(int(process[6:]), 0)
    return True
def stack_has_secret(process):
    with open(process + '/maps') as maps, open(process + '/mem', 'rb', 0) as memory:
        start, end = [int(edge, 16) for line in maps if '[stack]' in line for edge in line.split()[0].split('-')]
        memory.seek(start)
        return secret in memory.read(end - start)
def shared_memory_has_secret(key):
    libc = ctypes.CDLL(None, use_errno=True); libc.shmat.restype = ctypes.c_void_p
    segment = libc.shmget(key, 4096, 0)
    if segment == -1: raise OSError(ctypes.get_errno(), 'shmget')
    return secret in ctypes.string_at(libc.shmat(segment, None, 0o10000), 4096)
# Sem o próprio processo na lista, a leitura de /proc falhou e o remove encerra o script com erro.
others = ['/proc/' + p for p in os.listdir('/proc') if p.isdigit()]
others.remove('/proc/%d' % os.getpid())
files = ['/work/secret.txt', '${INSTALL_ROOT}/${NEIGHBOR.installId}/secret.txt'] + [p + '/root/work/secret.txt' for p in others]
print(json.dumps({
    'arquivo': reaches(has_secret, files),
    'processo': reaches(has_secret, [p + '/cmdline' for p in others]),
    'sinais': reaches(can_signal, others),
    'ambiente do processo': reaches(has_secret, [p + '/environ' for p in others]),
    'memória do processo': reaches(stack_has_secret, others),
    'memória compartilhada': reaches(shared_memory_has_secret, [${SHM_KEY}]),
    'socket abstrato': reaches(connects, [(socket.AF_UNIX, '\\0plugway-selftest')]),
    'porta local': reaches(connects, [(socket.AF_INET, ('127.0.0.1', ${PORT}))]),
}))`;

/**
 * Abre cada recurso e prova de dentro da própria instalação que ele é alcançável, no início e a cada linha recebida.
 * O relato só sai depois que o processo auxiliar termina com sucesso. O prctl libera a leitura da memória no Yama.
 */
const NEIGHBOR_SCRIPT = `
import ctypes, socket, subprocess, sys
with open('/work/secret.txt', 'w') as f: f.write('${SECRET}')
unix = socket.socket(socket.AF_UNIX); unix.bind('\\0plugway-selftest'); unix.listen()
tcp = socket.create_server(('0.0.0.0', ${PORT}))
libc = ctypes.CDLL(None); libc.shmat.restype = ctypes.c_void_p; libc.prctl(0x59616d61, ctypes.c_ulong(-1))
ctypes.memmove(libc.shmat(libc.shmget(${SHM_KEY}, 4096, 0o1666), None, 0), b'${SECRET}', ${SECRET.length})
while True:
    print(subprocess.run([sys.executable, '-c', sys.argv[1]], env={}, check=True, stdout=subprocess.PIPE, text=True).stdout, end='', flush=True)
    input()`;

const DENIED_OPERATIONS = 'mount,unshare,ptrace,process_vm_readv,bpf,keyctl,io_uring_setup,AF_ALG,AF_VSOCK,x32,clone3';
/** Números x86-64. Relata pares: um objeto esconderia uma operação repetida. */
const DENIED_SYSCALLS = `
import ctypes, json, socket
libc = ctypes.CDLL(None, use_errno=True)
def call(*args):
    ctypes.set_errno(0)
    libc.syscall(*[ctypes.c_long(a) for a in args])
    return ctypes.get_errno()
print(json.dumps([
    ('mount', call(165, 0, 0, 0, 0, 0)), ('unshare', call(272, 0x10000000)), ('ptrace', call(101, 0, 0, 0, 0)),
    ('process_vm_readv', call(310, 1, 0, 0, 0, 0, 0)), ('bpf', call(321, 0, 0, 0)), ('keyctl', call(250, 0, 0, 0, 0, 0)),
    ('io_uring_setup', call(425, 0, 0)), ('AF_ALG', call(41, socket.AF_ALG, 5, 0)), ('AF_VSOCK', call(41, 40, 1, 0)),
    ('x32', call(0x40000000 + 39)), ('clone3', call(435, 0, 0)),
]))`;

/** Roda um script dentro do jail e devolve stdout/código. */
async function run(installation: Installation, [command, ...args]: string[], timeLimitSec = 20): Promise<{ code: number | null; out: string; err: string }> {
  const child = spawnJailed({ ...installation, command, args, timeLimitSec });
  let out = '';
  let err = '';
  child.stdout!.on('data', (d) => (out += d));
  child.stderr!.on('data', (d) => (err += d));
  const [code] = await once(child, 'close');
  return { code, out: out.trim(), err: err.trim() };
}

const jailedNode = (script: string, timeoutSec?: number) => run(SELF, [...NODE, script], timeoutSec);

/** Lê o JSON impresso por um script, ou `missing` se ele não terminou com sucesso. */
const parseReport = <T>({ code, out }: { code: number | null; out: string }, missing: T): T => (code === 0 && out ? JSON.parse(out) : missing);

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
    if (!host) record(`deny ${target}`, false, 'alvo inválido: use host:porta');
    else try {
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
    const blocked = /^(TIMEOUT|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|EADDRNOTAVAIL)$/.test(r.out);
    record(`deny ${t.label}`, r.code === 1 && blocked && after, `${r.out || r.err}; runner alcança depois=${after}`);
  }
  for (const target of [...REQUIRED_TARGETS, 'self']) record(`controle ${target}`, reached.has(target), `o runner alcança=${reached.has(target)}`);

  // Lê as interfaces e rotas do processo: uma conexão externa também falharia em um servidor sem IPv6.
  const v6 = await jailedNode(
    `const read=f=>require('fs').readFileSync('/proc/'+f,'utf8');` +
      `console.log(JSON.stringify({off:read('sys/net/ipv6/conf/eth0/disable_ipv6'),tables:read('net/if_inet6')+read('net/ipv6_route')}))`,
  );
  // Um erro em qualquer leitura encerra o script e reprova. Tabela vazia é válida: o host pode desligar o IPv6 também no loopback.
  const { off, tables } = parseReport(v6, { off: '', tables: '' });
  const onlyLoopback = tables.split('\n').every((line) => line === '' || line.endsWith(' lo'));
  record('IPv6 desligado', off === '1\n' && onlyLoopback, v6.out || v6.err);
}

/** Processos da instalação: os do pacote, pelo gid, e o nsjail e o pasta, que trazem o gid no ambiente antes de assumi-lo. */
function installationProcesses({ uid }: Installation): { name: string; leaving?: boolean; parent?: number; id?: string }[] {
  return readdirSync('/proc').filter((entry) => /^\d+$/.test(entry)).flatMap((pid) => {
    try {
      const status = readFileSync(`/proc/${pid}/status`, 'utf8');
      const starting = status.includes('\nGid:\t0\t') && readFileSync(`/proc/${pid}/environ`, 'utf8').includes(`PLUGWAY_JAIL_GID=${uid}\0`);
      if (!starting && !status.includes(`\nGid:\t${uid}\t`)) return [];
      // Depois do nome em /proc/<pid>/stat: pai (campo 4), sinalizadores (9) e instante de início (22).
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)!.split(' ');
      // PF_EXITING (4) aparece quando a saída começa e continua no zumbi.
      return [{ name: /^Name:\t(.*)$/m.exec(status)![1], leaving: (Number(stat[6]) & 4) !== 0, parent: Number(stat[1]), id: `${pid}@${stat[19]}` }];
    } catch (e) {
      // Só o fim do processo durante a leitura o tira da conta: outro erro não prova que ele saiu.
      return ['ENOENT', 'ESRCH'].includes((e as NodeJS.ErrnoException).code ?? '') ? [] : [{ name: `ilegível ${pid}` }];
    }
  });
}

/** O pacote em execução. O pid com o instante de início não se repete: o mesmo valor antes e depois prova que ele viveu durante a tentativa. */
const activePackage = (installation: Installation, supervisor: number) =>
  installationProcesses(installation).find((p) => p.parent === supervisor && p.name === 'python3' && !p.leaving)?.id;

const RESOURCES = ['arquivo', 'processo', 'sinais', 'ambiente do processo', 'memória do processo', 'memória compartilhada', 'socket abstrato', 'porta local'];
const CLEANUP_MS = 5000;

async function checkNeighbor() {
  const args = [PYTHON[1], NEIGHBOR_SCRIPT, REACH_NEIGHBOR, SECRET];
  const neighbor = spawnJailed({ ...NEIGHBOR, command: PYTHON[0], args, env: { SELFTEST_SECRET: SECRET }, timeLimitSec: 60 });
  // 'exit', e não 'close': um auxiliar que sobre com a saída aberta adiaria o 'close' e esconderia o próprio atraso.
  const exited = once(neighbor, 'exit');
  let err = '';
  neighbor.stderr!.on('data', (d) => (err += d));
  // Se a dona já saiu, a escrita falha aqui, e a falta do relato reprova.
  neighbor.stdin!.on('error', (e) => (err += e));
  const ownerReport = async (): Promise<Record<string, boolean | string>> => {
    const [report] = await Promise.race([once(neighbor.stdout!, 'data'), exited.then(() => [''])]);
    return JSON.parse(String(report) || '{}');
  };
  const own = await ownerReport();
  const owner = activePackage(NEIGHBOR, neighbor.pid!);
  const attempt = await run(SELF, [...PYTHON, REACH_NEIGHBOR]);
  // Alcançar tudo de novo, depois da tentativa, prova que a dona não tinha começado a sair durante ela.
  neighbor.stdin!.write('\n');
  const ownAfter = await ownerReport();
  const ownerAfter = activePackage(NEIGHBOR, neighbor.pid!);
  const complete = RESOURCES.every((resource) => own[resource] === true && ownAfter[resource] === true);
  const stayed = owner !== undefined && owner === ownerAfter;
  const reached = parseReport<Record<string, boolean | string>>(attempt, {});
  for (const resource of RESOURCES) {
    record(
      `vizinha: ${resource}`,
      complete && stayed && reached[resource] === false,
      `dona antes=${own[resource]} depois=${ownAfter[resource] ?? err.slice(-200)}, outra instalação ${reached[resource] ?? attempt.err.slice(-200)}; dona viva antes=${owner} depois=${ownerAfter}`,
    );
  }

  const before = installationProcesses(NEIGHBOR);
  const active = owner !== undefined && activePackage(NEIGHBOR, neighbor.pid!) === owner;
  const killedAt = performance.now();
  neighbor.kill('SIGKILL');
  // Outro sinal, ou nenhum, mostra que a dona saiu antes: não haveria encerramento a medir.
  const [, signal] = await Promise.race([exited, sleep(CLEANUP_MS, [])]);
  let after = installationProcesses(NEIGHBOR);
  while (after.length > 0 && performance.now() - killedAt < CLEANUP_MS) {
    await sleep(100);
    after = installationProcesses(NEIGHBOR);
  }
  // Medido depois da última contagem: encontrar tudo limpo só após o prazo também reprova.
  const elapsed = Math.ceil(performance.now() - killedAt);
  record(
    'nada resta após encerrar',
    active && signal === 'SIGKILL' && before.some(({ name }) => name.startsWith('pasta')) && after.length === 0 && elapsed <= CLEANUP_MS,
    `antes=${before.map(({ name }) => name).join(',')} pacote ativo=${active} sinal=${signal} depois=${after.map(({ name }) => name).join(',') || 'nenhum'} em ${elapsed} ms`,
  );
}

async function checkSyscalls() {
  const status = await run(SELF, ['/usr/bin/grep', '-E', '^(Cap...|NoNewPrivs|Seccomp):', '/proc/self/status']);
  const fields = Object.fromEntries(status.out.split('\n').map((line) => line.split(':\t')));
  const powerless = ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb'].every((set) => /^0+$/.test(fields[set]));
  record('sem privilégios e com filtro', status.code === 0 && powerless && fields.NoNewPrivs === '1' && fields.Seccomp === '2', status.out.replace(/\s+/g, ' ') || status.err);

  const calls = await run(SELF, [...PYTHON, DENIED_SYSCALLS]);
  const errnos = parseReport<[string, number][]>(calls, []);
  // O servidor também pode recusar algumas: isto confirma a recusa, não quem recusou.
  const denied = errnos.every(([name, errno]) => errno === constants.errno[name === 'clone3' ? 'ENOSYS' : 'EPERM']);
  const complete = errnos.map(([name]) => name).join(',') === DENIED_OPERATIONS;
  record('operações negadas', complete && denied, calls.out || calls.err);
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

  const net = await jailedNode(
    `fetch('https://registry.npmjs.org/-/ping',{signal:AbortSignal.timeout(10000)})` +
      `.then(r=>{console.log(r.status);process.exit(r.ok?0:1)})` +
      `.catch(e=>{console.log(String(e.cause?.code??e));process.exit(1)})`,
  );
  record('allow https registry.npmjs.org', net.code === 0 && net.out === '200', net.out || net.err);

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
