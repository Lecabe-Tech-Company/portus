const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');
process.env.SEMANTIC_SEARCH = 'off';

const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { buildHubServer } = require('../apps/mcp/dist/hub');
const { ADMIN_TOOL_NAMES } = require('../apps/mcp/dist/admin-tools');

async function listToolsFor(ctx) {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const server = buildHubServer(ctx);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await server.connect(st);
  await client.connect(ct);
  try {
    const res = await client.listTools();
    return res.tools.map((t) => t.name).sort();
  } finally {
    await client.close();
    await server.close();
  }
}

test('non-admin MCP sessions only expose list_mcp_tools and call_mcp_tool', async () => {
  const defaultTools = await listToolsFor({ grantId: 'g-1', userId: 'u-1' });
  assert.deepEqual(defaultTools, ['call_mcp_tool', 'list_mcp_tools']);

  const userTools = await listToolsFor({ grantId: 'g-1', userId: 'u-1', role: 'user' });
  assert.deepEqual(userTools, ['call_mcp_tool', 'list_mcp_tools']);
});

test('admin MCP sessions expose all plugway_admin_* tools alongside hub tools', async () => {
  const adminTools = await listToolsFor({ grantId: 'g-1', userId: 'u-1', role: 'admin' });
  const expected = ['call_mcp_tool', 'list_mcp_tools', ...ADMIN_TOOL_NAMES].sort();
  assert.deepEqual(adminTools, expected);
});

const hasDisposableDb =
  process.env.PLUGWAY_TEST_DISPOSABLE === '1' &&
  process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';

test('admin MCP tools enforce DB role re-check and execute catalog, MCP and API import workflows', { skip: !hasDisposableDb }, async () => {
  process.env.ALLOW_PRIVATE_UPSTREAMS = '1';
  const http = require('node:http');
  const core = require('../packages/core/dist');
  const { prisma } = core;
  const run = randomUUID().slice(0, 8);

  const sampleSpec = (baseUrl) =>
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: `Demo API ${run}`, version: '1.0.0' },
      servers: [{ url: baseUrl }],
      paths: {
        '/items': {
          get: { operationId: `listItems_${run}`, summary: 'List items', responses: { '200': { description: 'ok' } } },
        },
        '/items/{id}': {
          get: {
            operationId: `getItem_${run}`,
            summary: 'Get item',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    });

  let localOrigin = '';
  const srv = http.createServer((req, res) => {
    if (req.url === '/openapi.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(sampleSpec(localOrigin));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  localOrigin = `http://127.0.0.1:${srv.address().port}`;

  const [adminUser, regularUser] = await Promise.all([
    prisma.user.create({
      data: { email: `mcp-admin-${run}@example.test`, name: 'Admin Test', passwordHash: 'fixture', role: 'admin' },
    }),
    prisma.user.create({
      data: { email: `mcp-user-${run}@example.test`, name: 'User Test', passwordHash: 'fixture', role: 'user' },
    }),
  ]);

  const [adminGrant, regularGrant] = await Promise.all([
    prisma.accessGrant.create({
      data: { userId: adminUser.id, type: 'token', name: 'admin-grant', tokenPrefix: 'plw_adm', tokenHash: core.sha256(`adm-${run}`) },
    }),
    prisma.accessGrant.create({
      data: { userId: regularUser.id, type: 'token', name: 'user-grant', tokenPrefix: 'plw_usr', tokenHash: core.sha256(`usr-${run}`) },
    }),
  ]);

  const createdTemplateIds = [];

  async function withClient(ctx, fn) {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const server = buildHubServer(ctx);
    const client = new Client({ name: 'test-admin', version: '1.0.0' });
    await server.connect(st);
    await client.connect(ct);
    try {
      return await fn(client);
    } finally {
      await client.close();
      await server.close();
    }
  }

  try {
    // 1. Defense-in-depth: regular user pretending role='admin' in ctx is blocked by DB role check.
    await withClient({ grantId: regularGrant.id, userId: regularUser.id, role: 'admin' }, async (client) => {
      const denied = await client.callTool({ name: 'plugway_admin_list_catalog', arguments: {} });
      assert.equal(denied.isError, true);
      assert.match(denied.content[0].text, /Acesso negado/);
    });

    // 2. Admin publishes a remote MCP to catalog and imports an OpenAPI spec by URL.
    await withClient({ grantId: adminGrant.id, userId: adminUser.id, role: 'admin' }, async (client) => {
      const pubRes = await client.callTool({
        name: 'plugway_admin_publish_catalog_mcp',
        arguments: {
          name: `Test Remote ${run}`,
          slug: `test-remote-${run}`,
          description: 'Published via admin MCP tool',
          transport: 'http',
          url: `${localOrigin}/mcp`,
          upstreamAuth: 'none',
          visibility: 'private',
        },
      });
      assert.ok(!pubRes.isError, pubRes.content[0].text);
      const pubData = JSON.parse(pubRes.content[0].text);
      assert.equal(pubData.ok, true);
      assert.equal(pubData.template.status, 'approved');
      createdTemplateIds.push(pubData.template.id);

      // Import OpenAPI 3.0 spec via URL: dryRun preview first, then real import
      const dryRes = await client.callTool({
        name: 'plugway_admin_import_api',
        arguments: { url: `${localOrigin}/openapi.json`, dryRun: true },
      });
      assert.ok(!dryRes.isError, dryRes.content[0].text);
      const dryData = JSON.parse(dryRes.content[0].text);
      assert.equal(dryData.dryRun, true);
      assert.equal(dryData.operationsTotal, 2);

      const impRes = await client.callTool({
        name: 'plugway_admin_import_api',
        arguments: { url: `${localOrigin}/openapi.json`, serviceSlug: `demo-api-${run}`, dryRun: false },
      });
      assert.ok(!impRes.isError, impRes.content[0].text);
      const impData = JSON.parse(impRes.content[0].text);
      assert.equal(impData.ok, true);
      assert.equal(impData.createdCount, 2);
      assert.equal(impData.service.slug, `demo-api-${run}`);

      // List APIs via plugway_admin_manage_api
      const apisRes = await client.callTool({
        name: 'plugway_admin_manage_api',
        arguments: { action: 'list_apis', query: `demo-api-${run}` },
      });
      assert.ok(!apisRes.isError, apisRes.content[0].text);
      const apisData = JSON.parse(apisRes.content[0].text);
      assert.equal(apisData.total, 1);
      assert.equal(apisData.apis[0].endpointCount, 2);

      // Delete the published template cleanly via plugway_admin_manage_catalog_mcp
      const delTplRes = await client.callTool({
        name: 'plugway_admin_manage_catalog_mcp',
        arguments: { templateId: pubData.template.id, action: 'delete' },
      });
      assert.ok(!delTplRes.isError, delTplRes.content[0].text);
    });
  } finally {
    srv.close();
    if (createdTemplateIds.length) {
      await prisma.template.deleteMany({ where: { id: { in: createdTemplateIds } } }).catch(() => undefined);
    }
    await prisma.user.deleteMany({ where: { id: { in: [adminUser.id, regularUser.id] } } }).catch(() => undefined);
    await prisma.$disconnect();
  }
});
