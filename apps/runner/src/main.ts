import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { healthReport } from '@plugway/shared';
import { spawnJailed, cgroupReady, JAIL_UID_MIN, JAIL_UID_MAX } from './jail';
import { CALL_TIMEOUT_MS, StdioPool, type StdioSpec } from './pool';

const SECRET = process.env.RUNNER_SHARED_SECRET ?? '';
if (!SECRET) {
  console.error('RUNNER_SHARED_SECRET ausente');
  process.exit(1);
}

const pool = new StdioPool();
const app = express();
app.disable('x-powered-by');

/** Sobe um jail trivial: prova que namespaces e montagens funcionam neste host. */
function jailWorks(): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    let err = '';
    const child = spawnJailed({
      installId: 'healthcheck',
      uid: JAIL_UID_MIN + 999 + 9000,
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
  res.status(report.status === 'ok' ? 200 : 503).json({ ...report, processes: pool.size });
});

// API interna (SPEC §9.1). Só a rede sandbox alcança o runner; o segredo é uma segunda barreira.
const auth: express.RequestHandler = (req, res, next) => {
  const got = Buffer.from(req.get('authorization')?.replace(/^Bearer /, '') ?? '');
  const want = Buffer.from(SECRET);
  if (got.length !== want.length || !timingSafeEqual(got, want)) {
    res.status(401).json({ error: 'não autorizado' });
    return;
  }
  next();
};

interface RpcBody {
  installationId: string;
  uid: number;
  spec: StdioSpec;
  method: 'tools/list' | 'tools/call';
  params: { name?: string; arguments?: Record<string, unknown>; cursor?: string };
}

function validSpec(spec: unknown): spec is StdioSpec {
  const s = spec as StdioSpec;
  return (
    !!s &&
    typeof s.command === 'string' &&
    ['/usr/local/bin/npx', '/usr/local/bin/uvx'].includes(s.command) &&
    Array.isArray(s.args) &&
    s.args.every((a) => typeof a === 'string') &&
    typeof s.env === 'object'
  );
}

app.post('/rpc', auth, express.json({ limit: '4mb' }), async (req, res) => {
  const body = req.body as RpcBody;
  if (!/^[0-9a-f-]{36}$/.test(body.installationId ?? '') || !(body.uid >= JAIL_UID_MIN && body.uid <= JAIL_UID_MAX) || !validSpec(body.spec)) {
    res.status(400).json({ error: 'pedido inválido' });
    return;
  }
  try {
    const client = await pool.get(body.installationId, body.uid, body.spec);
    if (body.method === 'tools/list') {
      const tools = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor ? { cursor } : {});
        tools.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor && tools.length < 2000);
      res.json({ result: { tools } });
    } else if (body.method === 'tools/call' && body.params?.name) {
      const result = await client.callTool({ name: body.params.name, arguments: body.params.arguments ?? {} }, undefined, {
        timeout: CALL_TIMEOUT_MS,
      });
      res.json({ result });
    } else {
      res.status(400).json({ error: 'método inválido' });
    }
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/stop', auth, express.json(), async (req, res) => {
  const id = String(req.body?.installationId ?? '');
  await pool.stop(id);
  res.json({ ok: true });
});

const port = Number(process.env.PORT ?? 3003);
const server = app.listen(port, '0.0.0.0', () => console.log(`runner listening on ${port}`));
process.on('SIGTERM', () => {
  void pool.stopAll().finally(() => server.close(() => process.exit(0)));
});
