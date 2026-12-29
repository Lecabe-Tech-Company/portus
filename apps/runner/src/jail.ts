import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, chownSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RunnerSandboxUnavailableError } from '@plugway/shared';

/** Faixa de uids das instalações. iptables (entrypoint.sh) bloqueia a rede interna para ela. */
export const JAIL_UID_MIN = 20000;
export const JAIL_UID_MAX = 29999;
export const JAIL_DIAGNOSTIC_UID_MIN = JAIL_UID_MIN - 4;
const INSIDE_UID = 1000;

export const INSTALL_ROOT = process.env.RUNNER_INSTALL_ROOT ?? '/var/lib/plugway/inst';
const JAIL_PATH = '/usr/local/bin:/usr/bin:/bin';
export const NSJAIL_BIN = '/usr/local/bin/nsjail';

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
const PRODUCTION = process.env.NODE_ENV === 'production';
const FIREWALL_CHECK = '/usr/local/bin/runner-entrypoint';
const FIREWALL_ARGS = ['--check-sandbox'];
const FIREWALL_OPTIONS = { timeout: 1500, windowsHide: true, env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin' } };
const MEMORY_BYTES = LIMITS.memMb * 1024 * 1024;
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
  if (!limitsReady()) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(FIREWALL_CHECK, FIREWALL_ARGS, FIREWALL_OPTIONS, (err) => resolve(!err && limitsReady()));
  });
}

function cgroupArgs(): string[] {
  const limited = limitsReady();
  if (PRODUCTION) {
    if (!limited || spawnSync(FIREWALL_CHECK, FIREWALL_ARGS, { ...FIREWALL_OPTIONS, stdio: 'ignore' }).status !== 0) {
      throw new RunnerSandboxUnavailableError();
    }
  } else if (!limited) {
    return [];
  }
  return [
    '--use_cgroupv2',
    '--cgroupv2_mount', CGROUP_JAILS,
    '--cgroup_mem_max', String(MEMORY_BYTES),
    // Sem isso o processo vai para o swap e o limite de memória não vale.
    '--cgroup_mem_swap_max', '0',
    '--cgroup_pids_max', String(LIMITS.pids),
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

  return {
    get ready() { return ready; },
    async assertReady() {
      if (PRODUCTION && !(await refresh())) throw new RunnerSandboxUnavailableError();
    },
    markUnavailable() { ready = false; },
  };
}
