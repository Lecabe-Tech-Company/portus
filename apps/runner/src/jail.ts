import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, chownSync, existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { RunnerSandboxUnavailableError } from '@plugway/shared';

/** Faixa de uids e gids das instalações. iptables (entrypoint.sh) bloqueia a rede interna para ela. */
export const JAIL_UID_MIN = 20000;
export const JAIL_UID_MAX = 29999;
export const JAIL_DIAGNOSTIC_UID_MIN = JAIL_UID_MIN - 4;
const INSIDE_UID = 1000;

export const INSTALL_ROOT = process.env.RUNNER_INSTALL_ROOT ?? '/var/lib/plugway/inst';
const JAIL_PATH = '/usr/local/bin:/usr/bin:/bin';
const PRODUCTION = process.env.NODE_ENV === 'production';
const RUNNER_ENTRYPOINT = '/usr/local/bin/runner-entrypoint';
// O entrypoint verifica o firewall no processo de lançamento, sem bloquear o runner, e prepara o pasta para o nsjail.
export const NSJAIL_BIN = RUNNER_ENTRYPOINT;

// No x86-64 o filtro compara só o número da chamada, e a ABI x32 repete as mesmas chamadas a partir deste bit.
const X32_SYSCALL_BIT = 0x40000000;
const X32_SYSCALLS = Array.from({ length: 1024 }, (_, nr) => `SYSCALL[${X32_SYSCALL_BIT + nr}]`).join(', ');
/** Filtro do processo em kafel (SPEC RN-SBX-06). Chamadas de outras arquiteturas encerram o processo. */
const SECCOMP_POLICY = `
ERRNO(1) {
  mount, umount, pivot_root, chroot, unshare, setns, mount_setattr, open_by_handle_at,
  open_tree, open_tree_attr, move_mount, fsopen, fsconfig, fsmount, fspick,
  ptrace, process_vm_readv, process_vm_writev, pidfd_getfd, perf_event_open, userfaultfd,
  bpf, init_module, finit_module, delete_module, kexec_load, kexec_file_load,
  add_key, request_key, keyctl, io_uring_setup, io_uring_enter, io_uring_register,
  swapon, swapoff, reboot, acct, quotactl, settimeofday, clock_settime, iopl, ioperm, syslog,
  ${X32_SYSCALLS},
  clone(flags) { (flags & 0x7E020000) != 0 },
  socket(domain) { domain == 17 || domain == 38 || domain == 40 }
}
ERRNO(38) { clone3 }
DEFAULT ALLOW`;

/**
 * Só entrega o processo ao pacote com a rede pronta: a rota para 10.255.255.1 é o último passo do pasta.
 * Também exige ler, na própria interface, que o IPv6 está desligado. Um kernel sem IPv6 não tem esse ajuste e recusa o pacote:
 * a falta do arquivo não se distingue de uma consulta que falhou.
 * O read do dash não serve aqui: ele lê byte a byte, e /proc/sys só responde à primeira leitura.
 */
const WAIT_FOR_NETWORK = `
until /usr/bin/grep -q 01FFFF0A /proc/net/route; do
  [ $((tries += 1)) -lt 80 ] || { echo 'a rede do processo não ficou pronta' >&2; exit 1; }
  /usr/bin/sleep 0.05
done
off=$(/usr/bin/cat /proc/sys/net/ipv6/conf/eth0/disable_ipv6) && [ "$off" = 1 ] || { echo 'o IPv6 da interface não foi confirmado como desligado' >&2; exit 1; }
exec "$@"`;

export interface JailSpec {
  /** Id estável da instalação; vira o diretório /work. */
  installId: string;
  /** UID externo exclusivo da instalação; a faixa abaixo de JAIL_UID_MIN é reservada para diagnósticos locais. */
  uid: number;
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** 0 = sem limite (processo persistente). */
  timeLimitSec?: number;
}

/** Limites por processo (SPEC §9.1). Não são quotas: protegem o host. */
export const LIMITS = Object.freeze({
  memMb: Number(process.env.RUNNER_JAIL_MEM_MB ?? 512),
  pids: Number(process.env.RUNNER_JAIL_PIDS ?? 128),
  cpuMsPerSec: Number(process.env.RUNNER_JAIL_CPU_MS ?? 500),
});

const CGROUP_JAILS = '/sys/fs/cgroup/jails';
const MEMORY_BYTES = LIMITS.memMb * 1024 * 1024;
const PROCESS_LIMITS = {
  'memory.max': String(MEMORY_BYTES),
  'memory.swap.max': '0',
  'pids.max': String(LIMITS.pids),
  'cpu.max': `${LIMITS.cpuMsPerSec * 1000} 1000000`,
};
const LIMITS_VALID = Object.values(LIMITS).every((limit) => Number.isSafeInteger(limit) && limit > 0)
  && Number.isSafeInteger(MEMORY_BYTES)
  // O nsjail 3.6 converte ms/s para µs multiplicando em uint32.
  && LIMITS.cpuMsPerSec * 1000 <= 0xffff_ffff;

/** true quando o entrypoint conseguiu delegar o cgroup v2 (memory + pids + cpu). */
export function cgroupReady(): boolean {
  try {
    const controllers = readFileSync(join(CGROUP_JAILS, 'cgroup.subtree_control'), 'utf8').trim().split(/\s+/);
    return ['memory', 'pids', 'cpu'].every((controller) => controllers.includes(controller));
  } catch {
    return false;
  }
}

function limitsReady(): boolean {
  return LIMITS_VALID && cgroupReady();
}

function checkProtection(): Promise<boolean> {
  if (!limitsReady() || !existsSync(`/proc/self/task/${process.pid}/children`)) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(RUNNER_ENTRYPOINT, ['--check-sandbox'], { timeout: 1500, windowsHide: true, env: {} }, (err) => resolve(!err && limitsReady()));
  });
}

/** Em modo once, o nsjail 3.6 aplica os limites ao filho direto, não ao PID do transporte. O outro filho é o pasta. */
export function processCgroup(pid: number): string | undefined {
  const children = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(/\s+/);
  return children.map((child) => join(CGROUP_JAILS, `NSJAIL.${child}`)).find((group) => existsSync(group));
}

function processLimitsReady(pid: number): boolean {
  try {
    const group = processCgroup(pid);
    if (!group) return false;
    if (!Object.entries(PROCESS_LIMITS).every(([file, expected]) => readFileSync(join(group, file), 'utf8').trim() === expected)) {
      return false;
    }
    return readFileSync(join(group, 'cgroup.procs'), 'utf8').trim().split(/\s+/).includes(extname(group).slice(1));
  } catch {
    return false;
  }
}

function cgroupArgs(): string[] {
  if (!limitsReady()) {
    if (PRODUCTION) throw new RunnerSandboxUnavailableError();
    return [];
  }
  return [
    '--use_cgroupv2',
    '--cgroupv2_mount', CGROUP_JAILS,
    '--cgroup_mem_max', PROCESS_LIMITS['memory.max'],
    // Sem isso o processo vai para o swap e o limite de memória não vale.
    '--cgroup_mem_swap_max', PROCESS_LIMITS['memory.swap.max'],
    '--cgroup_pids_max', PROCESS_LIMITS['pids.max'],
    '--cgroup_cpu_ms_per_sec', String(LIMITS.cpuMsPerSec),
  ];
}

export function workDir(installId: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(installId)) throw new Error('installId inválido');
  return join(INSTALL_ROOT, installId);
}

/**
 * Sobe um processo dentro do nsjail.
 * - Namespaces: user, mount, pid, ipc, uts, cgroup e rede, com saída pelo pasta filtrada por iptables.
 * - FS: /usr e /etc somente leitura, /tmp efêmero, /work = diretório da instalação.
 * - Env: só o que vier em spec.env (nada do runner vaza).
 */
export function jailArgs(spec: JailSpec): string[] {
  if (!Number.isInteger(spec.uid) || spec.uid < JAIL_DIAGNOSTIC_UID_MIN || spec.uid > JAIL_UID_MAX) {
    throw new Error('uid fora da faixa');
  }
  const limits = cgroupArgs();
  const dir = workDir(spec.installId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chownSync(dir, spec.uid, spec.uid);

  const base = { HOME: '/work', PATH: JAIL_PATH };
  const assignments = (env: Record<string, string>) => Object.entries(env).map(([k, v]) => `${k}=${v}`);
  return [
    PRODUCTION ? '--run-protected-jail' : '--run-jail', String(spec.uid),
    '--mode', 'o',
    '--quiet',
    '--use_pasta',
    '--seccomp_string', SECCOMP_POLICY,
    '--user', `${INSIDE_UID}:${spec.uid}:1`,
    '--group', `${INSIDE_UID}:${spec.uid}:1`,
    '--hostname', 'plugway-jail',
    '--cwd', '/work',
    '--time_limit', String(spec.timeLimitSec ?? 0),
    '--rlimit_as', 'inf',
    '--rlimit_nproc', '256',
    '--rlimit_nofile', '1024',
    '--rlimit_fsize', '512',
    ...limits,
    '-R', '/usr',
    '-R', '/etc',
    '-R', '/run/plugway-resolv.conf:/etc/resolv.conf',
    '-s', 'usr/bin:/bin',
    '-s', 'usr/sbin:/sbin',
    '-s', 'usr/lib:/lib',
    '-s', 'usr/lib64:/lib64',
    '-B', '/dev/null',
    '-B', '/dev/zero',
    '-R', '/dev/urandom',
    '-R', '/dev/random',
    '-T', '/tmp',
    '-B', `${dir}:/work`,
    ...assignments(base).flatMap((assignment) => ['-E', assignment]),
    '--',
    '/bin/sh', '-c', WAIT_FOR_NETWORK, 'sh',
    // A configuração do pacote só entra depois da espera: nem altera os comandos dela, nem chega incompleta.
    '/usr/bin/env', '-i', '--', ...assignments({ ...base, ...spec.env }),
    spec.command,
    ...spec.args,
  ];
}

export function spawnJailed(spec: JailSpec): ChildProcess {
  const nsArgs = jailArgs(spec);
  // env vazio: nada do runner (ex. RUNNER_SHARED_SECRET) chega ao nsjail nem ao jail.
  return spawn(NSJAIL_BIN, nsArgs, { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
}

/** Esperas antes de repetir a sonda inicial: uma falha passageira não exige reiniciar o runner. */
const PROBE_RETRY_MS = [2_000, 5_000, 15_000];

/** Roda um processo no sandbox. Devolve o motivo da falha, ou undefined se passou. */
async function probeSandbox(): Promise<string | undefined> {
  if (!(await checkProtection())) return 'firewall ou limites por processo não confirmados';
  try {
    const child = spawnJailed({
      installId: 'healthcheck',
      uid: JAIL_DIAGNOSTIC_UID_MIN,
      command: '/bin/true',
      args: [],
      timeLimitSec: 5,
    });
    child.stdout?.resume();
    let stderr = '';
    child.stderr?.on('data', (d) => (stderr += d));
    // O time_limit do nsjail não cobre um travamento durante a preparação do jail.
    const timeout = setTimeout(() => child.kill('SIGKILL'), 6000);
    timeout.unref();
    try {
      const [code, signal] = await once(child, 'close');
      return code === 0 ? undefined : `nsjail terminou com ${signal ?? code}: ${stderr.trim().slice(-300)}`;
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    return String(err);
  }
}

async function runBootProbe(): Promise<boolean> {
  const delays = [0, ...PROBE_RETRY_MS];
  for (const [index, delay] of delays.entries()) {
    await sleep(delay, undefined, { ref: false });
    const failure = await probeSandbox();
    if (failure === undefined) return true;
    if (PRODUCTION) console.warn(`runner: verificação do sandbox não passou (${index + 1}/${delays.length}): ${failure}`);
  }
  return false;
}

export function startSandboxMonitor() {
  let bootPassed = false;
  let ready = false;
  let checking: Promise<boolean> | undefined;

  function refresh(): Promise<boolean> {
    if (!bootPassed) return Promise.resolve(false);
    checking ??= checkProtection().then((ok) => {
      ready = ok;
      return ok;
    }).finally(() => {
      checking = undefined;
    });
    return checking;
  }

  void runBootProbe().then((ok) => {
    bootPassed = ok;
    if (ok) void refresh();
  });
  setInterval(() => void refresh(), 5000).unref();

  async function assertReady(): Promise<void> {
    if (!PRODUCTION) return;
    // Uma leitura iniciada antes do fim da espera no pool ou na página não autoriza o próximo envio.
    if (checking) await checking;
    if (!(await refresh()) || !ready) throw new RunnerSandboxUnavailableError();
  }

  return {
    get ready() { return ready; },
    assertReady,
    async dispatch<T>(client: Client, send: () => Promise<T>): Promise<T> {
      await assertReady();
      if (PRODUCTION && !ready) throw new RunnerSandboxUnavailableError();
      const transport = client.transport;
      const pid = transport instanceof StdioClientTransport ? transport.pid : undefined;
      // O SDK limpa o PID ao pedir o encerramento, antes de remover a conexão.
      if (!transport || pid === null) throw new Error('O conector de pacote encerrou a conexão.');
      if (PRODUCTION && (!pid || !processLimitsReady(pid))) {
        ready = false;
        void client.close().catch(() => console.warn('runner: falha ao encerrar processo sem limites confirmados'));
        throw new RunnerSandboxUnavailableError();
      }
      return send();
    },
    markUnavailable() { ready = false; },
  };
}
