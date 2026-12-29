// Roda em um processo próprio, sobre a árvore indicada em PROBE_ROOT (a versão anterior ou a atual): autentica o token
// pela fronteira real do hub, lista o que a chave enxerga e chama o endpoint que exige a credencial configurada.
// Imprime uma única linha PROBE_RESULT:<json>, com a mesma forma nas duas versões, para o teste comparar.
const path = require('node:path');

const root = process.env.PROBE_ROOT;
const needs = (m) => require(require.resolve(m, { paths: [root] }));
const core = require(path.join(root, 'packages/core/dist'));
const { PlugwayOAuthProvider } = require(path.join(root, 'apps/mcp/dist/oauth-provider'));
const { buildHubServer } = require(path.join(root, 'apps/mcp/dist/hub'));
const { Client } = needs('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = needs('@modelcontextprotocol/sdk/inMemory.js');

const asJson = (r) => JSON.parse(r.content[0].text);

(async () => {
  if (process.env.PROBE_REFRESH_INSTALLATION) await core.refreshToolCache(process.env.PROBE_REFRESH_INSTALLATION);
  const provider = new PlugwayOAuthProvider(null);
  const info = await provider.verifyAccessToken(process.env.PROBE_TOKEN);
  const rejected = [];
  for (const bad of JSON.parse(process.env.PROBE_REJECT ?? '[]')) rejected.push(await provider.verifyAccessToken(bad).then(() => 'aceito', (e) => e.message));

  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const hub = buildHubServer({ userId: info.extra.userId, grantId: info.extra.grantId });
  const client = new Client({ name: 'legacy-key-probe', version: '1.0.0' });
  await hub.connect(serverSide);
  await client.connect(clientSide);
  const overview = asJson(await client.callTool({ name: 'list_mcp_tools', arguments: {} }));
  // Texto cru: uma conta sem a instalação REST recebe uma recusa, não JSON.
  const listed = JSON.stringify((await client.callTool({ name: 'call_mcp_tool', arguments: { mcp: 'plugway-rest', tool: 'list_api_endpoints' } })).content);
  const called = await client.callTool({ name: 'call_mcp_tool', arguments: { mcp: 'plugway-rest', tool: 'call_api_endpoint', arguments: { slug: 'clientes' } } });
  const result = {
    auth: { grantId: info.extra.grantId, userId: info.extra.userId, role: info.extra.role, allowAdminTools: info.extra.allowAdminTools },
    rejected,
    mcps: overview.mcps.map((m) => m.mcp).sort(),
    sees: { own: listed.includes('clientes'), other: listed.includes('Clientes do Bruno') },
    // O executor oculta o caminho do destino quando usa credencial: o recebimento é conferido na fixture, pelo teste.
    call: { isError: called.isError === true },
  };
  await client.close();
  await hub.close();
  process.stdout.write('PROBE_RESULT:' + JSON.stringify(result) + '\n', () => process.exit(0));
})().catch((e) => {
  process.stderr.write('PROBE_ERROR:' + (e?.stack ?? e) + '\n');
  process.exit(1);
});
