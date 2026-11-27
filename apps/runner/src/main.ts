import express from 'express';
import { healthReport } from '@portus/shared';
import { spawnJailed, cgroupReady, JAIL_UID_MIN } from './jail';

const app = express();
app.disable('x-powered-by');

/** Sobe um jail trivial: prova que namespaces e montagens funcionam neste host. */
function jailWorks(): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    let err = '';
    const child = spawnJailed({
      installId: 'healthcheck',
      uid: JAIL_UID_MIN + 999,
      command: '/bin/true',
      args: [],
      timeLimitSec: 5,
    });
    child.stderr!.on('data', (d) => (err += d));
    child.on('error', (e) => resolve({ ok: false, error: String(e) }));
    child.on('close', (code) =>
      resolve(code === 0 ? { ok: true } : { ok: false, error: `nsjail saiu com ${code}: ${err.slice(-300)}` }),
    );
  });
}

app.get('/health', async (_req, res) => {
  const cgroup = cgroupReady()
    ? { ok: true }
    : { ok: false, error: 'cgroup v2 indisponível: limites de memória/PIDs/CPU desligados' };
  const report = healthReport('runner', { jail: await jailWorks(), cgroup });
  res.status(report.status === 'ok' ? 200 : 503).json(report);
});

// API interna de processos stdio (autenticada por RUNNER_SHARED_SECRET) entra na fase 4 (SPEC §9.1).

const port = Number(process.env.PORT ?? 3003);
const server = app.listen(port, '0.0.0.0', () => console.log(`runner listening on ${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
