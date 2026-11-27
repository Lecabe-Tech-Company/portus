import express from 'express';
import { healthReport } from '@portus/shared';

const RUNNER_URL = process.env.RUNNER_URL ?? 'http://runner:3003';
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback, uniquelocal');

app.get('/mcp/health', async (_req, res) => {
  let runner: { ok: boolean; error?: string };
  try {
    const r = await fetch(`${RUNNER_URL}/health`, { signal: AbortSignal.timeout(3000) });
    runner = r.ok ? { ok: true } : { ok: false, error: `HTTP ${r.status}` };
  } catch (err) {
    runner = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const report = healthReport('mcp', { runner });
  res.status(report.status === 'ok' ? 200 : 503).json(report);
});

// Endpoint MCP do hub (list_mcp_tools / call_mcp_tool) entra na fase 3 (SPEC §8).

const port = Number(process.env.PORT ?? 3002);
const server = app.listen(port, '0.0.0.0', () => console.log(`mcp listening on ${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
