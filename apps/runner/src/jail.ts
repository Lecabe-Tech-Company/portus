import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, chownSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Faixa de uids das instalações. iptables (entrypoint.sh) bloqueia a rede interna para ela. */
export const JAIL_UID_MIN = 20000;
export const JAIL_UID_MAX = 29999;
const INSIDE_UID = 1000;

export const INSTALL_ROOT = process.env.RUNNER_INSTALL_ROOT ?? '/var/lib/plugway/inst';
const JAIL_PATH = '/usr/local/bin:/usr/bin:/bin';
export const NSJAIL_BIN = '/usr/local/bin/nsjail';

export interface JailSpec {
  /** Id estável da instalação; vira o diretório /work. */
  installId: string;
  /** uid exclusivo da instalação, dentro de [JAIL_UID_MIN, JAIL_UID_MAX]. */
  uid: number;
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** 0 = sem limite (processo persistente). */
  timeLimitSec?: number;
}

/** Limites por processo (SPEC §9.1). Não são quotas: protegem o host. */
export const LIMITS = {
  memMb: Number(process.env.RUNNER_JAIL_MEM_MB ?? 512),
  pids: Number(process.env.RUNNER_JAIL_PIDS ?? 128),
  cpuMsPerSec: Number(process.env.RUNNER_JAIL_CPU_MS ?? 500),
};

const CGROUP_JAILS = '/sys/fs/cgroup/jails';

/** true quando o entrypoint conseguiu delegar o cgroup v2 (memory + pids + cpu). */
export function cgroupReady(): boolean {
  try {
    const ctl = readFileSync(join(CGROUP_JAILS, 'cgroup.subtree_control'), 'utf8');
    return ['memory', 'pids', 'cpu'].every((c) => ctl.includes(c));
  } catch {
    return false;
  }
}

function cgroupArgs(): string[] {
  if (!cgroupReady()) return [];
  return [
    '--use_cgroupv2',
    '--cgroupv2_mount', CGROUP_JAILS,
    '--cgroup_mem_max', String(LIMITS.memMb * 1024 * 1024),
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
  if (spec.uid < JAIL_UID_MIN || spec.uid > JAIL_UID_MAX) throw new Error('uid fora da faixa');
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
    ...cgroupArgs(),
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
