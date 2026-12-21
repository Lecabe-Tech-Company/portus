// Testes da engine REST do Plugway (mapeamento de URL path/query, validação de inputSchema,
// mesclagem e proteção de headers secretos, anti-SSRF e execução HTTP GET/POST).
// Uso: npm run build -w @plugway/core && node apps/mcp/scripts/rest-test.mjs
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.DATABASE_URL ??= 'postgresql://x:x@localhost:5432/x';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.ENCRYPTION_KEY ??= '0'.repeat(64);
process.env.RUNNER_SHARED_SECRET ??= 'x';

const {
  assertPublicEndpointUrl,
  buildEndpointUrl,
  encryptEndpointHeaders,
  executeRestEndpoint,
  extractPathPlaceholders,
  mergeEndpointHeaders,
  RestValidationError,
  validateJsonSchema,
} = require('@plugway/core');

// 1. Placeholders de path e bloqueio de placeholder no host
assert.deepEqual(extractPathPlaceholders('https://api.exemplo.com/v1/clientes/{clienteId}/pedidos/{orderId}?a=1'), [
  'clienteId',
  'orderId',
]);
await assert.rejects(
  () => assertPublicEndpointUrl('https://{host}.exemplo.com/v1/x'),
  /domínio\/host/,
  'placeholder no host deve ser bloqueado',
);

// 2. Proteção anti-SSRF quando ALLOW_PRIVATE_UPSTREAMS está desligado
delete process.env.ALLOW_PRIVATE_UPSTREAMS;
await assert.rejects(
  () => assertPublicEndpointUrl('http://127.0.0.1:8080/internal/{id}'),
  { code: 'DESTINATION_DENIED' },
  'IP interno bloqueado pelo anti-SSRF',
);

// Liga ALLOW_PRIVATE_UPSTREAMS apenas para o servidor mock local em 127.0.0.1
process.env.ALLOW_PRIVATE_UPSTREAMS = '1';

// 3. Mapeamento de path + query (sourceKey, defaultValue, tipo, query extra)
const mappings = [
  { name: 'clienteId', in: 'path', sourceKey: 'cliente', type: 'string', description: '', required: true, defaultValue: '' },
  { name: 'page_size', in: 'query', sourceKey: 'limite', type: 'integer', description: '', required: false, defaultValue: '20' },
  { name: 'active', in: 'query', sourceKey: '', type: 'boolean', description: '', required: true, defaultValue: '' },
];

const built = await buildEndpointUrl('http://127.0.0.1:9999/v1/clientes/{clienteId}/pedidos', mappings, {
  pathParams: { cliente: 'cli/42' },
  query: { limite: 10, active: true, status: 'open' },
});
assert.equal(built.pathname, '/v1/clientes/cli%2F42/pedidos');
assert.equal(built.searchParams.get('page_size'), '10');
assert.equal(built.searchParams.get('active'), 'true');
assert.equal(built.searchParams.get('status'), 'open');

// defaultValue aplicado quando omitido
const builtDefault = await buildEndpointUrl('http://127.0.0.1:9999/v1/clientes/{clienteId}/pedidos', mappings, {
  params: { cliente: '99', active: 'false' },
});
assert.equal(builtDefault.searchParams.get('page_size'), '20');
assert.equal(builtDefault.searchParams.get('active'), 'false');

// erro quando obrigatório está ausente ou tipo inválido
await assert.rejects(
  () => buildEndpointUrl('http://127.0.0.1:9999/v1/clientes/{clienteId}/pedidos', mappings, { query: { active: true } }),
  RestValidationError,
  'path obrigatório ausente',
);
await assert.rejects(
  () => buildEndpointUrl('http://127.0.0.1:9999/v1/clientes/{clienteId}/pedidos', mappings, { pathParams: { cliente: '1' } }),
  RestValidationError,
  'query obrigatória ausente',
);
await assert.rejects(
  () => buildEndpointUrl('http://127.0.0.1:9999/v1/clientes/{clienteId}/pedidos', mappings, { pathParams: { cliente: '1' }, query: { active: true, limite: 'abc' } }),
  RestValidationError,
  'tipo integer inválido',
);
console.log('OK mapeamento de URL (path + query)');

// 4. Mesclagem de cabeçalhos: enriquece padrões e protege segredos
const merged = mergeEndpointHeaders(
  [
    { name: 'Authorization', value: 'Bearer secret-token', secret: true },
    { name: 'X-Source', value: 'plugway-default', secret: false },
  ],
  {
    authorization: 'Bearer tentativa-de-sobrescrita',
    'x-source': 'mcp-override',
    'X-Tenant-Id': 'tenant-123',
    Host: 'evil.com',
  },
  true,
);
assert.equal(merged.Authorization, 'Bearer secret-token', 'segredo não pode ser sobrescrito');
assert.equal(merged['x-source'], 'mcp-override', 'header não-secreto pode ser sobrescrito');
assert.equal(merged['X-Tenant-Id'], 'tenant-123', 'header extra da chamada MCP é adicionado');
assert.equal(merged.Host, undefined, 'header hop-by-hop bloqueado');
assert.equal(merged['Content-Type'], 'application/json', 'Content-Type automático com body');
console.log('OK mesclagem e proteção de headers');

// 5. Validação de inputSchema
const schema = {
  type: 'object',
  required: ['clienteId', 'valor'],
  additionalProperties: false,
  properties: {
    clienteId: { type: 'string', minLength: 2 },
    valor: { type: 'number', minimum: 1 },
    moeda: { type: 'string', enum: ['BRL', 'USD'] },
  },
};
assert.deepEqual(validateJsonSchema(schema, { clienteId: 'c1', valor: 50, moeda: 'BRL' }), []);
const errs = validateJsonSchema(schema, { clienteId: 'x', valor: 0, moeda: 'EUR', extra: 1 });
assert.ok(errs.length >= 4, `esperado >=4 erros, veio: ${errs.join('; ')}`);
console.log('OK validação de inputSchema');

// 6. Execução HTTP real contra servidor mock (GET e POST)
const received = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const rawBody = Buffer.concat(chunks).toString('utf8');
    received.push({ method: req.method, url: req.url, headers: req.headers, body: rawBody ? JSON.parse(rawBody) : null });
    if (req.url?.startsWith('/v1/fail')) {
      res.writeHead(422, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unprocessable' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, echoUrl: req.url, echoBody: rawBody ? JSON.parse(rawBody) : null }));
  });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

try {
  const getEp = {
    id: 'ep-1',
    userId: 'u-1',
    slug: 'listar-pedidos',
    name: 'Listar pedidos',
    description: 'Lista pedidos do cliente',
    method: 'GET',
    url: `http://127.0.0.1:${port}/v1/clientes/{clienteId}/pedidos`,
    headers: encryptEndpointHeaders([
      { name: 'Authorization', value: 'Bearer api-secret', secret: true },
      { name: 'X-Env', value: 'prod', secret: false },
    ]),
    urlParams: mappings,
    inputSchema: null,
    outputSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    timeoutMs: 10000,
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const getRes = await executeRestEndpoint(getEp, {
    pathParams: { cliente: '77' },
    query: { limite: 5, active: true, sort: 'desc' },
    headers: { Authorization: 'Bearer hacked', 'X-Trace': 'trace-9' },
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.ok, true);
  assert.equal(received[0].method, 'GET');
  assert.equal(received[0].url, '/v1/clientes/77/pedidos?page_size=5&active=true&sort=desc');
  assert.equal(received[0].headers.authorization, 'Bearer api-secret');
  assert.equal(received[0].headers['x-trace'], 'trace-9');
  assert.equal(received[0].headers['x-env'], 'prod');

  const postEp = {
    ...getEp,
    id: 'ep-2',
    slug: 'criar-cobranca',
    method: 'POST',
    url: `http://127.0.0.1:${port}/v1/cobrancas`,
    urlParams: [],
    inputSchema: schema,
  };

  // Input inválido falha antes de tocar o servidor HTTP
  await assert.rejects(
    () => executeRestEndpoint(postEp, { body: { clienteId: 'a', valor: -5 } }),
    RestValidationError,
    'body inválido deve ser rejeitado antes da requisição',
  );
  assert.equal(received.length, 1, 'servidor upstream não deve ser chamado com input inválido');

  const postRes = await executeRestEndpoint(postEp, {
    body: { clienteId: 'cli-10', valor: 150.5, moeda: 'BRL' },
    headers: { 'Idempotency-Key': 'idem-1' },
  });
  assert.equal(postRes.status, 200);
  assert.equal(postRes.ok, true);
  assert.deepEqual(received[1].body, { clienteId: 'cli-10', valor: 150.5, moeda: 'BRL' });
  assert.equal(received[1].headers['idempotency-key'], 'idem-1');

  // Erro HTTP 422 do upstream retorna status e body com ok=false
  const failEp = { ...postEp, url: `http://127.0.0.1:${port}/v1/fail`, inputSchema: null };
  const failRes = await executeRestEndpoint(failEp, { body: {} });
  assert.equal(failRes.status, 422);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.body, null, 'corpo de erro não é exposto quando a chamada contém segredos');

  console.log('OK execução HTTP GET, POST, validação pré-chamada e tratamento de erro 4xx');
} finally {
  server.close();
}

// 7. Invariante do hub: seis ferramentas estáveis no MCP (/mcp)
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { buildHubServer } = require('../dist/hub.js');
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
const hub = buildHubServer({ grantId: 'g-1', userId: 'u-1' });
const client = new Client({ name: 'test', version: '0.1.0' });
await hub.connect(serverTransport);
await client.connect(clientTransport);
const listed = await client.listTools();
assert.deepEqual(
  listed.tools.map((t) => t.name).sort(),
  ['call_mcp_tool', 'import_plugin', 'list_mcp_tools', 'prepare_skill_download', 'read_skill', 'search_skills'],
  'Plugway deve expor as seis tools fixas no hub MCP',
);
await client.close();
await hub.close();
console.log('OK invariante de seis tools no hub MCP');

console.log('\nTODOS OS TESTES REST PASSARAM');
