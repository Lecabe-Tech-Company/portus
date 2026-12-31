import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, chownSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { RunnerSandboxUnavailableError } from '@plugway/shared';

/** Faixa de uids das instalações. iptables (entrypoint.sh) bloqueia a rede interna para ela. */
export const JAIL_UID_MIN = 20000;
export const JAIL_UID_MAX = 29999;
export const JAIL_DIAGNOSTIC_UID_MIN = JAIL_UID_MIN - 4;
const INSIDE_UID = 1000;

export const INSTALL_ROOT = process.env.RUNNER_INSTALL_ROOT ?? '/var/lib/plugway/inst';
const JAIL_PATH = '/usr/local/bin:/usr/bin:/bin';
const PRODUCTION = process.env.NODE_ENV === 'production';
const RUNNER_ENTRYPOINT = '/usr/local/bin/runner-entrypoint';
// O entrypoint pode verificar o firewall dentro do processo de lançamento sem bloquear o runner.
export const NSJAIL_BIN = PRODUCTION ? RUNNER_ENTRYPOINT : '/usr/local/bin/nsjail';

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

function processLimitsReady(pid: number): boolean {
  try {
    // Em modo once, o nsjail 3.6 aplica os limites ao filho direto, não ao PID do transporte.
    const child = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim();
    if (!/^[1-9]\d*$/.test(child)) return false;
    const group = join(CGROUP_JAILS, `NSJAIL.${child}`);
    if (!Object.entries(PROCESS_LIMITS).every(([file, expected]) => readFileSync(join(group, file), 'utf8').trim() === expected)) {
      return false;
    }
    return readFileSync(join(group, 'cgroup.procs'), 'utf8').trim().split(/\s+/).includes(child);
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
 * - Namespaces: user, mount, pid, ipc, uts, cgroup. A rede é a do runner (sem CLONE_NEWNET),
 *   filtrada por uid via iptables.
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

  const env = { HOME: '/work', PATH: JAIL_PATH, ...spec.env };
  return [
    ...(PRODUCTION ? ['--run-protected-jail'] : []),
    '--mode', 'o',
    '--quiet',
    '--disable_clone_newnet',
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
    ...Object.entries(env).flatMap(([k, v]) => ['-E', `${k}=${v}`]),
    '--',
    spec.command,
    ...spec.args,
  ];
}

export function spawnJailed(spec: JailSpec): ChildProcess {
  const nsArgs = jailArgs(spec);
  // env vazio: nada do runner (ex. RUNNER_SHARED_SECRET) chega ao nsjail nem ao jail.
  return spawn(NSJAIL_BIN, nsArgs, { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
}

async function probeSandbox(): Promise<boolean> {
  if (!(await checkProtection())) return false;
  try {
    const child = spawnJailed({
      installId: 'healthcheck',
      uid: JAIL_DIAGNOSTIC_UID_MIN,
      command: '/bin/true',
      args: [],
      timeLimitSec: 5,
    });
    child.stdout?.resume();
    child.stderr?.resume();
    // O time_limit do nsjail não cobre um travamento durante a preparação do jail.
    const timeout = setTimeout(() => child.kill('SIGKILL'), 6000);
    timeout.unref();
    try {
      const [code] = await once(child, 'close');
      return code === 0;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return false;
  }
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

  void probeSandbox().then((ok) => {
    bootPassed = ok;
    if (ok) void refresh();
    else if (PRODUCTION) console.warn('runner: verificação do sandbox não passou');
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
