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

// O transporte do REST (node:http com o IP já validado) e o fetch só alcançam a origem da fixture; qualquer outro destino derruba a sonda.
const allowedOrigin = new URL(process.env.PROBE_ALLOWED_ORIGIN).origin;
const targetOrigin = ([first]) => (typeof first === 'string' || first instanceof URL ? new URL(first).origin : `${first?.protocol ?? 'http:'}//${first?.hostname ?? first?.host}:${first?.port ?? 80}`);
const guarded = (call) => (...args) => {
  const origin = targetOrigin(args);
  if (origin !== allowedOrigin) throw new Error('HTTP fora da fixture negado: ' + origin);
  return call(...args);
};
for (const mod of [require('node:http'), require('node:https')]) mod.request = guarded(mod.request.bind(mod));
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => guarded(() => realFetch(input, { ...init, redirect: 'error' }))(input instanceof Request ? input.url : input);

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
  // A lista inteira e estruturada, para as duas versões serem comparadas campo a campo; sem a instalação REST a resposta é uma recusa em texto.
  const text = (await client.callTool({ name: 'call_mcp_tool', arguments: { mcp: 'plugway-rest', tool: 'list_api_endpoints' } })).content[0].text;
  let listed;
  try { listed = JSON.parse(text); } catch { listed = { refused: text }; }
  // PROBE_CALL=no: a conta só lista; chamar o destino é conferido uma vez, com a conta que tem a credencial configurada.
  const called = process.env.PROBE_CALL === 'no' ? null
    : await client.callTool({ name: 'call_mcp_tool', arguments: { mcp: 'plugway-rest', tool: 'call_api_endpoint', arguments: { slug: 'clientes' } } });
  const result = {
    auth: { grantId: info.extra.grantId, userId: info.extra.userId, role: info.extra.role, allowAdminTools: info.extra.allowAdminTools },
    rejected,
    mcps: overview.mcps.map((m) => m.mcp).sort(),
    endpoints: listed.endpoints ? [...listed.endpoints].sort((x, y) => String(x.slug).localeCompare(String(y.slug))) : listed,
    // O executor oculta o caminho do destino quando usa credencial: o recebimento é conferido na fixture, pelo teste.
    call: called ? { isError: called.isError === true } : null,
  };
  await client.close();
  await hub.close();
  process.stdout.write('PROBE_RESULT:' + JSON.stringify(result) + '\n', () => process.exit(0));
})().catch((e) => {
  process.stderr.write('PROBE_ERROR:' + (e?.stack ?? e) + '\n');
  process.exit(1);
});
