const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');
process.env.SEMANTIC_SEARCH = 'off';

const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { buildHubServer, rankTools } = require('../apps/mcp/dist/hub');
const {
  ADMIN_CACHED_TOOLS,
  ADMIN_TOOL_NAMES,
  PLUGWAY_ADMIN_DESCRIPTION,
  PLUGWAY_ADMIN_NAME,
  PLUGWAY_ADMIN_SLUG,
} = require('../apps/mcp/dist/admin-tools');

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

test('hub exposes the six fixed tools at top level, including for admins with allowAdminTools=true', async () => {
  for (const ctx of [
    { grantId: 'g-1', userId: 'u-1' },
    { grantId: 'g-1', userId: 'u-1', role: 'user', allowAdminTools: true },
    { grantId: 'g-1', userId: 'u-1', role: 'admin', allowAdminTools: false },
    { grantId: 'g-1', userId: 'u-1', role: 'admin', allowAdminTools: true },
  ]) {
    const tools = await listToolsFor(ctx);
    assert.deepEqual(tools, ['call_mcp_tool', 'import_plugin', 'list_mcp_tools', 'prepare_skill_download', 'read_skill', 'search_skills']);
  }
});

test('plugway-admin virtual MCP defines the admin tools and ranks properly in list_mcp_tools semantic/keyword search', async () => {
  assert.deepEqual(
    ADMIN_CACHED_TOOLS.map((t) => t.name),
    [...ADMIN_TOOL_NAMES],
  );
  for (const t of ADMIN_CACHED_TOOLS) {
    assert.equal(t.inputSchema.type, 'object');
    assert.ok(t.description && t.description.length > 10);
  }

  const adminEntry = {
    id: PLUGWAY_ADMIN_SLUG,
    slug: PLUGWAY_ADMIN_SLUG,
    name: PLUGWAY_ADMIN_NAME,
    transport: 'admin',
    status: 'ok',
    description: PLUGWAY_ADMIN_DESCRIPTION,
    tools: ADMIN_CACHED_TOOLS,
    allowedTools: null,
    allowedEndpoints: null,
  };

  const apiRanked = await rankTools([adminEntry], 'importar api openapi url', 3);
  assert.ok(apiRanked.length > 0);
  assert.equal(apiRanked[0].t.name, 'import_api');

  const catalogRanked = await rankTools([adminEntry], 'publicar mcp no catalogo', 3);
  assert.ok(catalogRanked.map((r) => r.t.name).includes('publish_catalog_mcp'));
});

const hasDisposableDb =
  process.env.PLUGWAY_TEST_DISPOSABLE === '1' &&
  process.env.DATABASE_URL === 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';

test('plugway-admin behind list_mcp_tools/call_mcp_tool enforces role + grant.allowAdminTools and executes catalog, MCP and API workflows', { skip: !hasDisposableDb }, async () => {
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

  const samplePng = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex',
  );
  const sampleSvg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>',
    'utf8',
  );

  let localOrigin = '';
  const srv = http.createServer((req, res) => {
    if (req.url === '/openapi.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(sampleSpec(localOrigin));
      return;
    }
    if (req.url === '/logo.png') {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(samplePng);
      return;
    }
    if (req.url === '/logo.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      res.end(sampleSvg);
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

  const [adminGrant, adminGrantNoFlag, regularGrant] = await Promise.all([
    prisma.accessGrant.create({
      data: {
        userId: adminUser.id,
        type: 'token',
        name: 'admin-grant',
        tokenPrefix: 'plw_adm',
        tokenHash: core.sha256(`adm-${run}`),
        allowAdminTools: true,
      },
    }),
    prisma.accessGrant.create({
      data: {
        userId: adminUser.id,
        type: 'token',
        name: 'admin-grant-no-flag',
        tokenPrefix: 'plw_adn',
        tokenHash: core.sha256(`adn-${run}`),
        allowAdminTools: false,
      },
    }),
    prisma.accessGrant.create({
      data: {
        userId: regularUser.id,
        type: 'token',
        name: 'user-grant',
        tokenPrefix: 'plw_usr',
        tokenHash: core.sha256(`usr-${run}`),
        allowAdminTools: true,
      },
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
    // 1. Admin without allowAdminTools cannot see or call plugway-admin.
    await withClient({ grantId: adminGrantNoFlag.id, userId: adminUser.id, role: 'admin', allowAdminTools: false }, async (client) => {
      const listRes = await client.callTool({ name: 'list_mcp_tools', arguments: { mcp: PLUGWAY_ADMIN_SLUG } });
      assert.equal(listRes.isError, true);

      const callRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: { mcp: PLUGWAY_ADMIN_SLUG, tool: 'list_catalog', arguments: {} },
      });
      assert.equal(callRes.isError, true);
      assert.match(callRes.content[0].text, /não está liberado/);
    });

    // 2. Defense-in-depth: regular user pretending role='admin' in ctx is blocked by DB role check.
    await withClient({ grantId: regularGrant.id, userId: regularUser.id, role: 'admin', allowAdminTools: true }, async (client) => {
      const denied = await client.callTool({
        name: 'call_mcp_tool',
        arguments: { mcp: PLUGWAY_ADMIN_SLUG, tool: 'list_catalog', arguments: {} },
      });
      assert.equal(denied.isError, true);
      assert.match(denied.content[0].text, /Acesso negado/);
    });

    // 3. Defense-in-depth: admin with a grant where allowAdminTools=false in DB is also blocked.
    await withClient({ grantId: adminGrantNoFlag.id, userId: adminUser.id, role: 'admin', allowAdminTools: true }, async (client) => {
      const denied = await client.callTool({
        name: 'call_mcp_tool',
        arguments: { mcp: PLUGWAY_ADMIN_SLUG, tool: 'list_catalog', arguments: {} },
      });
      assert.equal(denied.isError, true);
      assert.match(denied.content[0].text, /permissão de administração MCP/);
    });

    // 4. Admin with allowAdminTools=true discovers plugway-admin via list_mcp_tools and runs workflows via call_mcp_tool.
    await withClient({ grantId: adminGrant.id, userId: adminUser.id, role: 'admin', allowAdminTools: true }, async (client) => {
      const overview = await client.callTool({ name: 'list_mcp_tools', arguments: {} });
      assert.ok(!overview.isError, overview.content[0].text);
      const overviewData = JSON.parse(overview.content[0].text);
      const adminMcp = overviewData.mcps.find((m) => m.mcp === PLUGWAY_ADMIN_SLUG);
      assert.ok(adminMcp, 'plugway-admin should appear in list_mcp_tools() overview');
      assert.equal(adminMcp.tool_count, ADMIN_TOOL_NAMES.length);
      assert.deepEqual(adminMcp.tools, [...ADMIN_TOOL_NAMES]);

      const schemaRes = await client.callTool({
        name: 'list_mcp_tools',
        arguments: { mcp: PLUGWAY_ADMIN_SLUG, tool: 'import_api' },
      });
      assert.ok(!schemaRes.isError, schemaRes.content[0].text);
      const schemaData = JSON.parse(schemaRes.content[0].text);
      assert.equal(schemaData.tools.length, 1);
      assert.equal(schemaData.tools[0].tool, 'import_api');
      assert.equal(schemaData.tools[0].inputSchema.type, 'object');

      const pubRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'publish_catalog_mcp',
          arguments: {
            name: `Test Remote ${run}`,
            slug: `test-remote-${run}`,
            description: 'Published via admin MCP tool',
            transport: 'http',
            url: `${localOrigin}/mcp`,
            logoUrl: `${localOrigin}/logo.png`,
            upstreamAuth: 'none',
            visibility: 'private',
          },
        },
      });
      assert.ok(!pubRes.isError, pubRes.content[0].text);
      const pubData = JSON.parse(pubRes.content[0].text);
      assert.equal(pubData.ok, true);
      assert.equal(pubData.template.status, 'approved');
      assert.equal(pubData.template.hasLogo, true);
      createdTemplateIds.push(pubData.template.id);

      const savedTpl = await prisma.template.findUnique({ where: { id: pubData.template.id }, select: { logoUrl: true } });
      assert.ok(savedTpl?.logoUrl?.startsWith('data:image/png;base64,'));

      const changeCategory = (category) => client.callTool({
        name: 'call_mcp_tool',
        arguments: { mcp: PLUGWAY_ADMIN_SLUG, tool: 'update_connector_category', arguments: { connectorId: pubData.template.id, category } },
      });
      assert.ok((await changeCategory('  ')).isError);
      const changed = await changeCategory(' Dados ');
      assert.ok(!changed.isError, changed.content[0].text);
      assert.equal((await prisma.template.findUniqueOrThrow({ where: { id: pubData.template.id } })).category, 'Dados');

      // Update logo from an SVG image URL via manage_catalog_mcp
      const logoRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'manage_catalog_mcp',
          arguments: {
            templateId: pubData.template.id,
            action: 'update_logo',
            logoUrl: `${localOrigin}/logo.svg`,
          },
        },
      });
      assert.ok(!logoRes.isError, logoRes.content[0].text);
      const logoData = JSON.parse(logoRes.content[0].text);
      assert.equal(logoData.hasLogo, true);
      const updatedTpl = await prisma.template.findUnique({ where: { id: pubData.template.id }, select: { logoUrl: true } });
      assert.ok(updatedTpl?.logoUrl?.startsWith('data:image/svg+xml;base64,'));

      // Import OpenAPI 3.0 spec via URL: dryRun preview first, then real import
      const dryRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'import_api',
          arguments: { url: `${localOrigin}/openapi.json`, dryRun: true },
        },
      });
      assert.ok(!dryRes.isError, dryRes.content[0].text);
      const dryData = JSON.parse(dryRes.content[0].text);
      assert.equal(dryData.dryRun, true);
      assert.equal(dryData.operationsTotal, 2);

      const impRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'import_api',
          arguments: { url: `${localOrigin}/openapi.json`, serviceSlug: `demo-api-${run}`, dryRun: false },
        },
      });
      assert.ok(!impRes.isError, impRes.content[0].text);
      const impData = JSON.parse(impRes.content[0].text);
      assert.equal(impData.ok, true);
      assert.equal(impData.operationCount, 2);
      assert.equal(impData.definition.slug, `demo-api-${run}`);
      assert.equal(await prisma.restService.count({ where: { userId: adminUser.id, definitionId: impData.definition.id } }), 0);

      const instantiated = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'manage_api',
          arguments: { action: 'instantiate_api', definitionId: impData.definition.id, name: 'Conta A', slug: `demo-api-${run}` },
        },
      });
      assert.ok(!instantiated.isError, instantiated.content[0].text);

      // List API instances via manage_api.
      const apisRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'manage_api',
          arguments: { action: 'list_apis', query: `demo-api-${run}` },
        },
      });
      assert.ok(!apisRes.isError, apisRes.content[0].text);
      const apisData = JSON.parse(apisRes.content[0].text);
      assert.equal(apisData.total, 1);
      assert.equal(apisData.apis[0].endpointCount, 2);

      // Delete the published template cleanly via manage_catalog_mcp
      const delTplRes = await client.callTool({
        name: 'call_mcp_tool',
        arguments: {
          mcp: PLUGWAY_ADMIN_SLUG,
          tool: 'manage_catalog_mcp',
          arguments: { templateId: pubData.template.id, action: 'delete' },
        },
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
