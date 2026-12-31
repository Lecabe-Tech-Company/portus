import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { Redis } from 'ioredis';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { healthReport } from '@plugway/shared';
import { env, prisma } from '@plugway/core';
import { buildHubServer } from './hub';
import { warmup } from './semantic';
import { PlugwayOAuthProvider } from './oauth-provider';
import { TemporaryFiles } from './temporary-files';

const redis = new Redis(env.redisUrl, { maxRetriesPerRequest: 2 });
const provider = new PlugwayOAuthProvider(redis);
const issuer = new URL(env.appUrl);
const mcpUrl = new URL('/mcp', env.appUrl);
const files = new TemporaryFiles(join(tmpdir(), 'plugway-response-files'), `${mcpUrl.href}/files`);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback, uniquelocal');

app.get('/mcp/health', async (_req, res) => {
  const runner = await fetch(`${env.runnerUrl}/health`, { signal: AbortSignal.timeout(3000) })
    .then(async (r) => {
      if (!r.ok) {
        await r.body?.cancel();
        return { ok: false, sandboxOk: false };
      }
      const body = await r.json();
      return { ok: true, sandboxOk: body?.sandbox?.ok === true };
    })
    .catch(() => ({ ok: false, sandboxOk: false }));
  const report = healthReport('mcp', {
    runner: { ok: runner.ok },
    redis: await redis.ping().then(() => ({ ok: true }), () => ({ ok: false })),
  });
  res.status(report.status === 'ok' ? 200 : 503).json({ ...report, sandbox: { ok: runner.sandboxOk } });
});

// Authorization server OAuth 2.1 (SPEC §8.2): /authorize, /token, /register, /revoke e metadados .well-known.
app.use(
  mcpAuthRouter({
    provider,
    issuerUrl: issuer,
    baseUrl: issuer,
    resourceServerUrl: mcpUrl,
    resourceName: 'Plugway',
    serviceDocumentationUrl: new URL('/docs', env.appUrl),
    scopesSupported: [],
    clientRegistrationOptions: { clientSecretExpirySeconds: 0 },
  }),
);

const bearer = requireBearerAuth({
  verifier: provider,
  resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
});

// Endpoint do hub: Streamable HTTP sem sessão (cada request cria server + transport).
app.post('/mcp', express.json({ limit: '4mb' }), bearer, async (req, res) => {
  const extra = req.auth?.extra as { grantId: string; userId: string; role?: 'user' | 'admin'; allowAdminTools?: boolean };
  const server = buildHubServer({
    grantId: extra.grantId,
    userId: extra.userId,
    role: extra.role,
    allowAdminTools: Boolean(extra.allowAdminTools),
  }, redis, files);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('mcp request', err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Erro interno' }, id: null });
  }
});

app.get('/mcp/files/:token', files.serve);

// Modo stateless: sem stream GET nem DELETE de sessão.
const notAllowed: express.RequestHandler = (_req, res) => {
  res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Método não permitido' }, id: null });
};
app.get('/mcp', notAllowed);
app.delete('/mcp', notAllowed);

// O hub lê companyId nas tabelas de recursos e só atende com o schema da company aplicado (a migração roda no plugway-api).
// Espera o que este build precisa, e não o histórico de migrações: voltar a este build sobre um banco com migrações mais novas
// continua possível. Uma falha do Redis do plugway-api não entra nessa espera.
async function waitForSchema() {
  for (;;) {
    try {
      await prisma.company.findFirst({ select: { id: true } });
      return;
    } catch {
      console.log('Aguardando o schema do banco');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

async function start() {
  await waitForSchema();
  const port = Number(process.env.PORT ?? 3002);
  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`mcp listening on ${port}`);
    warmup(); // carrega o modelo de busca por sentido em segundo plano
  });
  process.on('SIGTERM', () => httpServer.close(() => process.exit(0)));
}
void start();
