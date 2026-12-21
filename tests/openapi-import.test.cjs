const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1');
assert.equal(process.env.NODE_ENV, 'test');
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');

const {
  parseApiSpec,
  discoverApiSpecFromUrl,
  buildEndpointUrl,
  normalizeUrlParams,
  SpecImportError,
  NetworkPolicyError,
  MAX_SPEC_BYTES,
  urlParamsSchema,
  OMIE_CREDENTIAL_FIELDS,
  encryptEndpointHeaders,
  executeRestEndpoint,
} = require('../packages/core/dist/index');
const { listOfficialRestPresets, previewOfficialRestPreset } = require('../apps/api/dist/rest-endpoints/official-rest-presets');

test('official REST presets supply compatible read-only models without storing credentials or inventing tenant URLs', () => {
  const catalog = listOfficialRestPresets();
  assert.equal(new Set(catalog.map(preset => preset.slug)).size, catalog.length);
  for (const slug of ['microsoft-graph', 'n8n', 'atlassian-jira', 'facebook-pages', 'instagram-business',
    'whatsapp-business', 'linkedin-oidc', 'google-drive-rest', 'salesforce-rest', 'olist-erp', 'stripe-rest',
    'omie-erp', 'conta-azul', 'bling', 'nuvemshop-rest', 'vtex-oms', 'asaas', 'gupy', 'factorial', 'bamboohr', 'focus-nfe', 'quickbooks-online']) {
    assert.ok(catalog.some(item => item.slug === slug), slug);
  }
  const slugs = new Set();
  for (const { slug, docsUrl, baseUrl, category, summary, authentication, operations } of catalog) {
    const preview = previewOfficialRestPreset(slug);
    assert.equal(preview.serviceSuggestion.slug, slug);
    assert.equal(preview.serviceSuggestion.docsUrl, docsUrl);
    assert.equal(preview.serviceSuggestion.sourceFormat, 'official-rest');
    assert.deepEqual(preview.servers, baseUrl ? [baseUrl] : []);
    assert.ok(category && summary);
    assert.ok(['oauth2', 'api-key', 'bearer-token'].includes(authentication));
    assert.deepEqual(operations.map(({ id, ...operation }) => operation),
      preview.operations.map(({ name, path, method }) => ({ name, path, method })));
    assert.ok(preview.operations.length > 0);
    for (const operation of preview.operations) {
      assert.equal(operation.method, slug === 'omie-erp' ? 'POST' : 'GET');
      assert.equal(operation.compatible, true, operation.slug);
      assert.ok(!slugs.has(operation.slug), operation.slug);
      slugs.add(operation.slug);
      urlParamsSchema.parse(operation.urlParams);
    }
  }
  assert.equal(previewOfficialRestPreset('n8n').authSchemes[0].headerName, 'X-N8N-API-KEY');
  assert.equal(previewOfficialRestPreset('olist-erp').operations[0].path, '/produtos');
  assert.equal(previewOfficialRestPreset('focus-nfe').authSchemes[0].prefix, 'Basic ');
  const nuvemshop = previewOfficialRestPreset('nuvemshop-rest');
  assert.deepEqual(nuvemshop.servers, ['https://api.nuvemshop.com.br/2025-03']);
  assert.deepEqual(nuvemshop.authSchemes.map(item => item.headerName), ['Authorization', 'User-Agent']);
  assert.equal(previewOfficialRestPreset('missing-vendor'), undefined);
});

test('Omie fixes the call, sends protected credentials only in the official JSON body and blocks redirects', async (t) => {
  const preview = previewOfficialRestPreset('omie-erp');
  const [operation] = preview.operations;
  assert.deepEqual(preview.authSchemes.map(item => item.headerName), OMIE_CREDENTIAL_FIELDS);
  assert.deepEqual(Object.keys(operation.inputSchema.properties), ['pagina', 'registros_por_pagina']);

  const values = ['fixture-app-key-12345', 'fixture-app-secret-67890'];
  const endpoint = {
    id: 'fixture', userId: 'fixture', slug: operation.slug, enabled: true, method: operation.method,
    url: preview.servers[0] + operation.path, urlParams: [], inputSchema: operation.inputSchema,
    headers: encryptEndpointHeaders(OMIE_CREDENTIAL_FIELDS.map((name, i) => ({ name, value: values[i], secret: true }))),
    timeoutMs: 5000, responsePolicy: 'redacted_body',
  };
  const net = require('../packages/core/dist/net');
  const transport = require('../packages/core/dist/pinned-http');
  t.mock.method(net, 'assertPublicUrl', async raw => new URL(raw));
  let redirect = false;
  const request = t.mock.method(transport, 'pinnedHttpRequest', async (url, options) => {
    assert.equal(url.toString(), endpoint.url);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.ok(OMIE_CREDENTIAL_FIELDS.every(field => !Object.keys(options.headers).some(name => name.toLowerCase() === field.toLowerCase())));
    assert.deepEqual(JSON.parse(options.body), {
      call: 'ListarClientes', app_key: values[0], app_secret: values[1],
      param: [{ pagina: 2, registros_por_pagina: 20, apenas_importado_api: 'N' }],
    });
    if (redirect) return new Response(null, { status: 307, headers: { location: '/api/v1/geral/produtos/' } });
    return Response.json({ key: values[0], secret: values[1], pagina: 2 });
  });
  const body = { pagina: 2, registros_por_pagina: 20 };
  const result = await executeRestEndpoint(endpoint, { body, headers: { [OMIE_CREDENTIAL_FIELDS[1]]: 'agent-value' } });
  assert.equal(result.status, 200);
  assert.ok(values.every(value => !JSON.stringify(result).includes(value)));
  await assert.rejects(executeRestEndpoint({ ...endpoint, url: 'https://example.test/api/v1/geral/clientes/' }, { body }));
  await assert.rejects(executeRestEndpoint(endpoint, { body: { ...body, call: 'IncluirCliente' } }));
  assert.equal(request.mock.callCount(), 1);
  redirect = true;
  await assert.rejects(executeRestEndpoint(endpoint, { body }));
  assert.equal(request.mock.callCount(), 2);
});

const SAMPLE_OPENAPI_3_YAML = `
openapi: 3.0.3
info:
  title: Pedidos ERP API
  description: API oficial de pedidos e clientes
  version: 1.0.0
servers:
  - url: https://api.erp.example.com/v1
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
    apiKeyHeader:
      type: apiKey
      in: header
      name: X-Api-Key
    queryKey:
      type: apiKey
      in: query
      name: api_key
  schemas:
    BaseEntity:
      type: object
      properties:
        id:
          type: string
    OrderInput:
      allOf:
        - $ref: '#/components/schemas/BaseEntity'
        - type: object
          required:
            - customerId
            - amount
          properties:
            customerId:
              type: string
            amount:
              type: number
            note:
              type: string
              nullable: true
    OrderOutput:
      type: object
      properties:
        id:
          type: string
        status:
          type: string
paths:
  /orders:
    get:
      operationId: listOrders
      summary: Listar pedidos
      tags: [Pedidos]
      parameters:
        - name: page
          in: query
          required: false
          schema:
            type: integer
            default: 1
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/OrderOutput'
    post:
      operationId: createOrder
      summary: Criar pedido
      tags: [Pedidos]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/OrderInput'
      responses:
        '201':
          description: created
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/OrderOutput'
  /orders/{orderId}:
    parameters:
      - name: orderId
        in: path
        required: true
        schema:
          type: string
    put:
      operationId: replaceOrder
      summary: Substituir pedido
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/OrderInput'
      responses:
        '200':
          description: ok
    patch:
      operationId: patchOrder
      summary: Atualizar status do pedido
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                status:
                  type: string
      responses:
        '200':
          description: ok
    delete:
      operationId: deleteOrder
      summary: Remover pedido
      responses:
        '204':
          description: deleted
  /orders/upload:
    post:
      operationId: uploadReceipt
      summary: Upload de comprovante
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
      responses:
        '200':
          description: ok
`;

const SAMPLE_SWAGGER_2_JSON = JSON.stringify({
  swagger: '2.0',
  info: { title: 'CRM Legado', version: '2.0' },
  host: 'crm.example.com',
  basePath: '/api',
  schemes: ['https'],
  securityDefinitions: {
    ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-CRM-Key' },
  },
  definitions: {
    Lead: {
      type: 'object',
      required: ['email'],
      properties: { email: { type: 'string' }, score: { type: 'integer' } },
    },
  },
  paths: {
    '/leads/{id}': {
      get: {
        summary: 'Buscar lead',
        parameters: [
          { name: 'id', in: 'path', required: true, type: 'string' },
          { name: 'verbose', in: 'query', required: false, type: 'boolean' },
        ],
        responses: {
          200: { description: 'ok', schema: { $ref: '#/definitions/Lead' } },
        },
      },
      post: {
        summary: 'Criar lead',
        parameters: [
          { name: 'id', in: 'path', required: true, type: 'string' },
          { name: 'body', in: 'body', required: true, schema: { $ref: '#/definitions/Lead' } },
        ],
        responses: { 201: { description: 'created' } },
      },
    },
  },
});

const SAMPLE_POSTMAN_SCRIBE = JSON.stringify({
  info: {
    name: 'Laravel Scribe API',
    description: 'Generated by Knuckles Scribe',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: {
    type: 'bearer',
    bearer: [{ key: 'token', value: 'SUPER_SECRET_DO_NOT_IMPORT_12345', type: 'string' }],
  },
  variable: [{ key: 'baseUrl', value: 'https://laravel.example.com/api' }],
  item: [
    {
      name: 'Clientes',
      item: [
        {
          name: 'Listar clientes',
          request: {
            method: 'GET',
            header: [{ key: 'X-Tenant', value: 'secret-tenant-val' }],
            url: {
              raw: '{{baseUrl}}/clients/:clientId?active=true',
              variable: [{ key: 'clientId', value: '42', description: 'ID do cliente' }],
              query: [{ key: 'active', value: 'true', description: 'Filtrar ativos' }],
            },
          },
          response: [{ code: 200, body: '{"id":42,"name":"Acme"}' }],
        },
        {
          name: 'Criar cliente',
          request: {
            method: 'POST',
            url: '{{baseUrl}}/clients',
            body: { mode: 'raw', raw: '{"name":"Acme","credit":100.5}' },
          },
          response: [],
        },
      ],
    },
  ],
});

let fixtureServer;
let crossOriginServer;
let origin;
let crossOrigin;
let crossOriginHits = 0;

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

async function close(server) {
  if (!server) return;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}

before(async () => {
  crossOriginServer = http.createServer((_req, res) => {
    crossOriginHits++;
    res.writeHead(200, { 'content-type': 'application/json' }).end(SAMPLE_SWAGGER_2_JSON);
  });
  crossOrigin = await listen(crossOriginServer);

  fixtureServer = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    // 1. Knuckles Scribe HTML docs -> links to /docs.openapi (YAML) & /docs.postman
    if (reqPath === '/scribe-docs') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`
        <!doctype html><html><head><title>API Docs - Scribe</title></head>
        <body>
          <p>Powered by Knuckles Scribe</p>
          <a href="/docs.postman">View Postman collection</a>
          <a href="/docs.openapi">View OpenAPI spec</a>
        </body></html>
      `);
      return;
    }
    if (reqPath === '/docs.openapi') {
      res.writeHead(200, { 'content-type': 'application/yaml' }).end(SAMPLE_OPENAPI_3_YAML);
      return;
    }
    if (reqPath === '/docs.postman') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(SAMPLE_POSTMAN_SCRIBE);
      return;
    }

    // 2. NestJS / swagger-ui-express HTML + swagger-ui-init.js with embedded swaggerDoc
    if (reqPath === '/swagger') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`
        <!doctype html><html><body>
          <div id="swagger-ui"></div>
          <script src="/swagger/swagger-ui-init.js"></script>
        </body></html>
      `);
      return;
    }
    if (reqPath === '/swagger/swagger-ui-init.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' }).end(
        `window.onload = function() { var options = { "swaggerDoc": ${SAMPLE_SWAGGER_2_JSON}, "customOptions": {} }; SwaggerUIBundle(options); };`,
      );
      return;
    }

    // 3. Redoc HTML -> spec-url="/redoc-spec.yaml"
    if (reqPath === '/redoc') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(
        `<!doctype html><html><body><redoc spec-url="/redoc-spec.yaml"></redoc></body></html>`,
      );
      return;
    }
    if (reqPath === '/redoc-spec.yaml') {
      res.writeHead(200, { 'content-type': 'text/yaml' }).end(SAMPLE_OPENAPI_3_YAML);
      return;
    }

    // 4. Scalar HTML -> data-url="/scalar-spec.json"
    if (reqPath === '/scalar') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(
        `<!doctype html><html><body><script id="api-reference" data-url="/scalar-spec.json"></script></body></html>`,
      );
      return;
    }
    if (reqPath === '/scalar-spec.json') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(SAMPLE_SWAGGER_2_JSON);
      return;
    }

    // 5. Well-known fallback: root returns plain HTML with no links, /openapi.json serves spec
    if (reqPath === '/wellknown') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<html><body>Welcome to API</body></html>');
      return;
    }
    if (reqPath === '/openapi.json') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(SAMPLE_SWAGGER_2_JSON);
      return;
    }

    // 6. Cross-origin spec link in HTML MUST be ignored (zero requests to crossOriginServer!)
    if (reqPath === '/cross-origin-docs') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(
        `<html><body><redoc spec-url="${crossOrigin}/evil.json"></redoc></body></html>`,
      );
      return;
    }

    // 7. ReadMe.com portal with ssr-props (multiple OpenAPI files + current page schema)
    if (reqPath === '/readme-ref') {
      const ssrProps = {
        apiDefinitions: [
          { filename: 'auth-api.json', type: 'openapi' },
          { filename: 'harvest-api.json', type: 'openapi' },
        ],
        document: {
          api: {
            schema: {
              openapi: '3.1.0',
              info: { title: 'auth-api', version: '3.0' },
              servers: [{ url: 'https://auth.example.com' }],
              paths: { '/token': { post: { summary: 'Generate token', responses: { 200: { description: 'ok' } } } } },
            },
          },
        },
      };
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        `<!doctype html><html><head><meta name="readme-deploy" content="5.978.1"></head><body><script id="ssr-props" type="application/x-ssr-props">${JSON.stringify(ssrProps)}</script></body></html>`,
      );
      return;
    }
    if (reqPath === '/openapi') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        `<div class="container"><div class="header">All OpenAPI Files</div><a href="/openapi/auth-api.json">auth-api.json</a><a href="/openapi/harvest-api.json">harvest-api.json</a></div>`,
      );
      return;
    }
    if (reqPath === '/openapi/auth-api.json') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(SAMPLE_SWAGGER_2_JSON);
      return;
    }
    if (reqPath === '/openapi/harvest-api.json') {
      res.writeHead(200, { 'content-type': 'application/yaml' }).end(SAMPLE_OPENAPI_3_YAML);
      return;
    }

    // 8. ReadMe page where /openapi/* is disabled -> falls back to inline document.api.schema
    if (reqPath === '/readme-inline-only') {
      const ssrProps = {
        apiDefinitions: [{ filename: 'missing.json', type: 'openapi' }],
        document: {
          api: {
            schema: {
              openapi: '3.1.0',
              info: { title: 'Single Page API', version: '1.0' },
              servers: [{ url: 'https://single.example.com' }],
              paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } },
            },
          },
        },
      };
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        `<!doctype html><html><head><meta name="readme-deploy" content="5.978.1"></head><body><script id="ssr-props" type="application/x-ssr-props">${JSON.stringify(ssrProps)}</script></body></html>`,
      );
      return;
    }

    // 8b. Mintlify v2 (Vite/React Router) com múltiplos OpenAPI em metadados de navegação
    if (reqPath === '/mintlify-v2/transactions/create') {
      const html = `<!doctype html><html><head><link data-mint-head rel="alternate" type="text/markdown" href="/mintlify-v2/transactions/create.md"></head><body><script>window.__mintAssets="/_mintlify/assets";window.__DATA__={"nav":[{"title":"Checkout","openapi":"openapi/checkout.json GET /checkout/links","href":"/mintlify-v2/checkout/links"},{"title":"Criar transação","openapi":"openapi/psp.json POST /transactions","href":"/mintlify-v2/transactions/create"}]};</script></body></html>`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
      return;
    }
    if (reqPath === '/openapi/psp.json') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(SAMPLE_SWAGGER_2_JSON);
      return;
    }
    if (reqPath === '/openapi/checkout.json') {
      res.writeHead(200, { 'content-type': 'application/yaml' }).end(SAMPLE_OPENAPI_3_YAML);
      return;
    }

    // 9. Multi-page HTML/Markdown API Docs portal (Stripe-style window.__INITIAL_STATE__.navigation + .md child pages)
    if (reqPath === '/api-portal' || reqPath === '/api-portal/customers') {
      const accept = String(req.headers.accept || '');
      if (accept.startsWith('application/json')) {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ article: { title: 'Acme' } }));
        return;
      }
      const initState = {
        navigation: {
          topics: [
            {
              text: 'Customers',
              href: '/api-portal/customers',
              children: [
                { text: 'The Customer object', href: '/api-portal/customers/object', children: [] },
                { text: 'Create a customer', href: '/api-portal/customers/create', children: [] },
                { text: 'List customers', href: '/api-portal/customers/list', children: [] },
                { text: 'Delete a customer', href: '/api-portal/customers/delete', children: [] },
              ],
            },
            {
              text: 'Charges',
              href: '/api-portal/charges',
              children: [
                { text: 'Retrieve a charge', href: '/api-portal/charges/retrieve', children: [] },
              ],
            },
          ],
        },
      };
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        `<!doctype html><html><head><title>Acme Payments API Reference</title></head><body><script>window.__INITIAL_STATE__ = ${JSON.stringify(initState)};</script></body></html>`,
      );
      return;
    }
    if (reqPath === '/api-portal/customers/create.md') {
      res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(`# Create a customer

Creates a new customer object.

## Request

\`\`\`curl
curl -X POST https://api.acme-pay.example.com/v1/customers \\
  -H "Authorization: Bearer sk_live_NEVER_COPY_THIS_SECRET" \\
  --json '{"email":"ana@example.com","name":"Ana"}'
\`\`\`

### Response

\`\`\`json
{"id":"cus_123","email":"ana@example.com","active":true}
\`\`\`

## Parameters

- \`email\` (string, required)
  Customer email address.
- \`name\` (string, optional)
  Full name.
`);
      return;
    }
    if (reqPath === '/api-portal/customers/list.md') {
      res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(`# List customers

Returns a list of customers.

## Request

\`\`\`curl
curl -G https://api.acme-pay.example.com/v1/customers \\
  -u "sk_live_NEVER_COPY_BASIC:" \\
  -d limit=10
\`\`\`

### Response

\`\`\`json
{"data":[{"id":"cus_123"}]}
\`\`\`

## Parameters

- \`limit\` (integer, optional)
  Maximum number of items.
`);
      return;
    }
    if (reqPath === '/api-portal/customers/delete.md') {
      res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(`# Delete a customer

Deletes a customer permanently.

## Request

\`\`\`curl
curl -X DELETE https://api.acme-pay.example.com/v1/customers/{{CUSTOMER_ID}} \\
  -u "sk_live_NEVER_COPY_BASIC:"
\`\`\`

### Response

\`\`\`json
{"id":"cus_123","deleted":true}
\`\`\`

## Parameters

- \`id\` (string, required)
  Unique identifier for the customer.
`);
      return;
    }
    if (reqPath === '/api-portal/charges/retrieve.md') {
      res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(`# Retrieve a charge

Retrieves charge details.

## Request

\`\`\`curl
curl https://api.acme-pay.example.com/v1/charges/ch_3MmlLrLkdIwHu7ix0snN0B15 \\
  -u "sk_live_NEVER_COPY_BASIC:"
\`\`\`

### Response

\`\`\`json
{"id":"ch_3MmlLrLkdIwHu7ix0snN0B15","amount":1099}
\`\`\`
`);
      return;
    }

    res.writeHead(404).end('not found');
  });
  origin = await listen(fixtureServer);
});

after(async () => {
  await close(fixtureServer);
  await close(crossOriginServer);
  delete process.env.ALLOW_PRIVATE_UPSTREAMS;
});

test('T39 OpenAPI 3.0 YAML parser covers 5 HTTP methods, local $ref, allOf, nullable, auth schemes and incompatibility', () => {
  const preview = parseApiSpec(SAMPLE_OPENAPI_3_YAML);
  assert.equal(preview.detectedFormat, 'openapi3');
  assert.equal(preview.serviceSuggestion.name, 'Pedidos ERP API');
  assert.equal(preview.serviceSuggestion.slug, 'pedidos-erp-api');
  assert.deepEqual(preview.servers, ['https://api.erp.example.com/v1']);

  assert.equal(preview.summary.total, 6);
  assert.equal(preview.summary.compatible, 5);
  assert.equal(preview.summary.incompatible, 1);

  const methods = new Set(preview.operations.filter((o) => o.compatible).map((o) => o.method));
  assert.deepEqual(methods, new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']));

  const postOp = preview.operations.find((o) => o.method === 'POST' && o.path === '/orders');
  assert.ok(postOp?.inputSchema);
  assert.deepEqual(postOp.inputSchema.required, ['customerId', 'amount']);
  assert.ok(postOp.inputSchema.properties.id, 'allOf merged BaseEntity.id');
  assert.deepEqual(postOp.inputSchema.properties.note.type, ['string', 'null']);
  assert.ok(postOp.outputSchema?.properties?.status);

  const uploadOp = preview.operations.find((o) => o.path === '/orders/upload');
  assert.equal(uploadOp.compatible, false);
  assert.match(uploadOp.incompatibleReason, /multipart/i);

  const queryAuth = preview.authSchemes.find((a) => a.key === 'queryKey');
  assert.ok(queryAuth?.warning, 'apiKey in query emits warning');
  assert.ok(preview.authSchemes.some((a) => a.headerName === 'Authorization'));
  assert.ok(preview.authSchemes.some((a) => a.headerName === 'X-Api-Key'));
});

test('Large OpenAPI spec with 350+ operations parses all endpoints without truncation', () => {
  const paths = {};
  for (let i = 1; i <= 350; i++) {
    paths[`/items/resource-${i}`] = {
      get: {
        operationId: `getResource${i}`,
        summary: `Get resource ${i}`,
        responses: { 200: { description: 'ok' } },
      },
    };
  }
  const bigSpec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Big Enterprise API', version: '1.0.0' },
    servers: [{ url: 'https://big.example.com/v1' }],
    paths,
  });
  const preview = parseApiSpec(bigSpec);
  assert.equal(preview.summary.total, 350);
  assert.equal(preview.summary.compatible, 350);
  assert.equal(preview.summary.truncated, false);
  assert.equal(new Set(preview.operations.map((o) => o.slug)).size, 350);
});

test('Swagger 2.0 JSON parser resolves definitions, basePath/host and body parameter', () => {
  const preview = parseApiSpec(SAMPLE_SWAGGER_2_JSON);
  assert.equal(preview.detectedFormat, 'swagger2');
  assert.deepEqual(preview.servers, ['https://crm.example.com/api']);
  assert.equal(preview.summary.compatible, 2);

  const getLead = preview.operations.find((o) => o.method === 'GET');
  assert.equal(getLead.urlParams.length, 2);
  assert.equal(getLead.urlParams.find((p) => p.name === 'id').in, 'path');
  assert.equal(getLead.urlParams.find((p) => p.name === 'verbose').type, 'boolean');
  assert.ok(getLead.outputSchema?.properties?.email);

  const postLead = preview.operations.find((o) => o.method === 'POST');
  assert.ok(postLead.inputSchema?.properties?.email);
});

test('Postman / Knuckles Scribe collection imports paths/schemas without copying literal credentials (RN-EVO-072)', () => {
  const preview = parseApiSpec(SAMPLE_POSTMAN_SCRIBE);
  assert.equal(preview.detectedFormat, 'postman');
  assert.equal(preview.serviceSuggestion.sourceFormat, 'scribe');
  assert.equal(preview.servers[0], 'https://laravel.example.com/api');
  assert.equal(preview.operations.length, 2);

  const serialized = JSON.stringify(preview);
  assert.ok(!serialized.includes('SUPER_SECRET_DO_NOT_IMPORT_12345'), 'must never copy bearer token literal');
  assert.ok(!serialized.includes('secret-tenant-val'), 'must never copy header value literal');

  const getOp = preview.operations.find((o) => o.method === 'GET');
  assert.equal(getOp.path, '/clients/{clientId}');
  assert.ok(getOp.urlParams.some((p) => p.in === 'path' && p.name === 'clientId'));
  assert.ok(getOp.urlParams.some((p) => p.in === 'query' && p.name === 'active'));
  assert.ok(getOp.outputSchema?.properties?.name);
});

test('Multi-value query params (id[]) deduplicate cleanly with MCP sourceKey and expand arrays in buildEndpointUrl', async () => {
  // 1. Postman/Scribe com query param `id[]` repetido duas vezes
  const postmanMulti = JSON.stringify({
    info: { name: 'Financeiro', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [
      {
        name: 'Obter despesas por IDs',
        request: {
          method: 'GET',
          url: {
            raw: 'https://erp.example.com/v1/despesas?id[]=10&id[]=20',
            query: [
              { key: 'id[]', value: '10', description: 'Lista de IDs das despesas' },
              { key: 'id[]', value: '20' },
            ],
          },
        },
      },
    ],
  });

  const pmPreview = parseApiSpec(postmanMulti);
  assert.equal(pmPreview.operations.length, 1);
  const pmParams = pmPreview.operations[0].urlParams;
  assert.equal(pmParams.length, 1, 'duplicate id[] query entries must collapse into 1 multi-param');
  assert.equal(pmParams[0].name, 'id[]');
  assert.equal(pmParams[0].multiple, true);
  assert.equal(pmParams[0].sourceKey, 'id', 'clean MCP sourceKey without brackets');

  // 2. OpenAPI 3 com query param array de integers
  const oasMulti = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'ERP', version: '1.0' },
    servers: [{ url: 'https://erp.example.com/v1' }],
    paths: {
      '/despesas': {
        get: {
          operationId: 'obterPorIds',
          parameters: [
            { name: 'id[]', in: 'query', required: true, schema: { type: 'array', items: { type: 'integer' } } },
          ],
          responses: { 200: { description: 'ok' } },
        },
      },
    },
  });
  const oasPreview = parseApiSpec(oasMulti);
  const oasParam = oasPreview.operations[0].urlParams[0];
  assert.equal(oasParam.name, 'id[]');
  assert.equal(oasParam.type, 'integer');
  assert.equal(oasParam.multiple, true);
  assert.equal(oasParam.sourceKey, 'id');

  // 3. Execução via buildEndpointUrl: agente MCP envia { params: { id: [101, 102] } } -> ?id[]=101&id[]=102
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  const built = await buildEndpointUrl('http://127.0.0.1:1/v1/despesas', normalizeUrlParams([oasParam]), {
    params: { id: [101, 102] },
  });
  assert.deepEqual(built.searchParams.getAll('id[]'), ['101', '102']);
});

test('T41 security negatives: external $ref, custom YAML tags and oversized spec are rejected with zero I/O', () => {
  const externalRefSpec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Evil', version: '1.0' },
    paths: {
      '/x': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { $ref: 'http://169.254.169.254/latest/meta-data/' } } },
          },
          responses: { 200: { description: 'ok' } },
        },
      },
    },
  });
  assert.throws(
    () => parseApiSpec(externalRefSpec),
    (err) => err instanceof SpecImportError && err.code === 'EXTERNAL_REF_DENIED',
  );

  const customTagYaml = 'openapi: 3.0.3\ninfo:\n  title: !!js/function "function(){}"\npaths: {}\n';
  assert.throws(
    () => parseApiSpec(customTagYaml),
    (err) => err instanceof SpecImportError && err.code === 'YAML_UNSAFE_TAG',
  );

  const huge = 'a'.repeat(MAX_SPEC_BYTES + 10);
  assert.throws(
    () => parseApiSpec(huge),
    (err) => err instanceof SpecImportError && err.code === 'SPEC_TOO_LARGE',
  );
});

test('Smart URL auto-discovery detects Knuckles Scribe, NestJS Swagger UI init.js, Redoc, Scalar, ReadMe and well-known fallback', async () => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';

  // Knuckles Scribe HTML -> prefers /docs.openapi (OpenAPI 3) over /docs.postman
  const scribe = await discoverApiSpecFromUrl(`${origin}/scribe-docs`);
  assert.equal(scribe.preview.detectedFormat, 'openapi3');
  assert.match(scribe.preview.detectedFramework, /Scribe/i);
  assert.equal(scribe.specUrl, `${origin}/docs.openapi`);
  assert.equal(scribe.preview.summary.compatible, 5);

  // NestJS / swagger-ui-express -> extracts embedded swaggerDoc from swagger-ui-init.js
  const nestSwagger = await discoverApiSpecFromUrl(`${origin}/swagger`);
  assert.equal(nestSwagger.preview.detectedFormat, 'swagger2');
  assert.equal(nestSwagger.preview.serviceSuggestion.name, 'CRM Legado');

  // Redoc -> follows same-origin spec-url
  const redoc = await discoverApiSpecFromUrl(`${origin}/redoc`);
  assert.equal(redoc.preview.detectedFormat, 'openapi3');
  assert.equal(redoc.specUrl, `${origin}/redoc-spec.yaml`);

  // Scalar -> follows same-origin data-url
  const scalar = await discoverApiSpecFromUrl(`${origin}/scalar`);
  assert.equal(scalar.preview.detectedFormat, 'swagger2');
  assert.equal(scalar.specUrl, `${origin}/scalar-spec.json`);

  // ReadMe portal -> extracts apiDefinitions from ssr-props, resolves /openapi/auth-api.json and exposes discoveredSpecs switcher
  const readme = await discoverApiSpecFromUrl(`${origin}/readme-ref`);
  assert.equal(readme.preview.detectedFramework, 'ReadMe');
  assert.equal(readme.specUrl, `${origin}/openapi/auth-api.json`);
  assert.equal(readme.preview.discoveredSpecs?.length, 2);
  assert.ok(readme.preview.discoveredSpecs.some((s) => s.url === `${origin}/openapi/harvest-api.json`));

  // ReadMe /openapi directory index HTML -> extracts both same-origin specs
  const readmeDir = await discoverApiSpecFromUrl(`${origin}/openapi`);
  assert.equal(readmeDir.specUrl, `${origin}/openapi/auth-api.json`);
  assert.equal(readmeDir.preview.discoveredSpecs?.length, 2);

  // Mintlify v2 portal -> prioritizes spec matching current page (/openapi/psp.json) and exposes sibling specs
  const mintlifyV2 = await discoverApiSpecFromUrl(`${origin}/mintlify-v2/transactions/create`);
  assert.equal(mintlifyV2.preview.detectedFramework, 'Mintlify');
  assert.equal(mintlifyV2.specUrl, `${origin}/openapi/psp.json`);
  assert.equal(mintlifyV2.preview.discoveredSpecs?.length, 2);
  assert.ok(mintlifyV2.preview.discoveredSpecs.some((s) => s.url === `${origin}/openapi/checkout.json`));

  // Well-known probing fallback (/openapi.json)
  const wk = await discoverApiSpecFromUrl(`${origin}/wellknown`);
  assert.equal(wk.preview.detectedFormat, 'swagger2');
  assert.equal(wk.specUrl, `${origin}/openapi.json`);
});

test('Same-origin child-page docs crawler extracts endpoints from child .md pages (Stripe-style) without copying secrets', async () => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  // Dedicated loopback server with NO /openapi.json so crawler Tier 5 is exercised!
  const docsOnlyServer = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath.startsWith('/api-portal')) {
      fixtureServer.emit('request', req, res);
      return;
    }
    res.writeHead(404).end('not found');
  });
  const docsOrigin = await listen(docsOnlyServer);
  try {
    const crawled = await discoverApiSpecFromUrl(`${docsOrigin}/api-portal`);
    assert.equal(crawled.preview.detectedFormat, 'docs');
    assert.equal(crawled.preview.servers[0], 'https://api.acme-pay.example.com');
    assert.equal(crawled.preview.summary.total, 4);
    assert.equal(crawled.preview.discoveredSpecs?.length, 2);

    const createOp = crawled.preview.operations.find((o) => o.method === 'POST' && o.path === '/v1/customers');
    assert.ok(createOp?.inputSchema?.properties?.email);
    assert.deepEqual(createOp.inputSchema.required, ['email']);
    assert.ok(createOp.outputSchema?.properties?.active);

    const delOp = crawled.preview.operations.find((o) => o.method === 'DELETE' && o.path === '/v1/customers/{customer_id}');
    assert.ok(delOp);
    assert.ok(delOp.urlParams.some((p) => p.in === 'path' && p.name === 'customer_id' && p.description.includes('Unique identifier')));
    assert.equal(delOp.inputSchema, null, 'id doc param must merge into customer_id path param instead of creating body schema');

    const chargeOp = crawled.preview.operations.find((o) => o.method === 'GET' && o.path === '/v1/charges/{id}');
    assert.ok(chargeOp, 'literal example ID ch_3Mml... must be normalized to {id}');
    assert.ok(chargeOp.urlParams.some((p) => p.in === 'path' && p.name === 'id'));

    const listOp = crawled.preview.operations.find((o) => o.method === 'GET' && o.path === '/v1/customers');
    assert.ok(listOp?.urlParams.some((p) => p.in === 'query' && p.name === 'limit'));

    // Subpágina de seção (ex.: /api-portal/customers) faz crawl apenas daquela seção mas preserva as seções irmãs do portal
    const subSection = await discoverApiSpecFromUrl(`${docsOrigin}/api-portal/customers`);
    assert.equal(subSection.preview.detectedFormat, 'docs');
    assert.equal(subSection.preview.summary.total, 3);
    assert.equal(subSection.preview.discoveredSpecs?.length, 2);

    const serialized = JSON.stringify(crawled.preview);
    assert.ok(!serialized.includes('sk_live_NEVER_COPY_THIS_SECRET'), 'must never copy bearer token from curl');
    assert.ok(!serialized.includes('sk_live_NEVER_COPY_BASIC'), 'must never copy basic auth from curl');
  } finally {
    await close(docsOnlyServer);
  }
});

test('URL auto-discovery enforces SSRF block on private IPs and never fetches cross-origin spec links', async () => {
  delete process.env.ALLOW_PRIVATE_UPSTREAMS;
  await assert.rejects(
    discoverApiSpecFromUrl('http://169.254.169.254/latest/meta-data/'),
    (err) => err instanceof NetworkPolicyError && err.code === 'DESTINATION_DENIED',
  );
  await assert.rejects(
    discoverApiSpecFromUrl(`${origin}/scribe-docs`),
    (err) => err instanceof NetworkPolicyError && err.code === 'DESTINATION_DENIED',
  );

  // Even when loopback is allowed in disposable test mode, cross-origin spec links MUST NOT be fetched
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  crossOriginHits = 0;
  // Note: /cross-origin-docs falls through to well-known /openapi.json on same origin, but crossOriginServer MUST receive 0 hits
  const res = await discoverApiSpecFromUrl(`${origin}/cross-origin-docs`);
  assert.equal(crossOriginHits, 0, 'cross-origin spec link must never be fetched');
  assert.equal(res.specUrl, `${origin}/openapi.json`);
});
