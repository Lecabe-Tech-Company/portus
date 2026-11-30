import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

process.env.DATABASE_URL ??= 'postgresql://test:test@localhost/test';
process.env.REDIS_URL ??= 'redis://localhost';
process.env.ENCRYPTION_KEY ??= '0'.repeat(64);
process.env.RUNNER_SHARED_SECRET ??= 'test';

const writes = [];
globalThis.__plugwayPrisma = {
  accessGrantInstallation: { findMany: async () => [] },
  callLog: { create: async () => ({}) },
  template: { updateMany: async (query) => { writes.push(query); return { count: 1 }; } },
};
const require = createRequire(import.meta.url);
const { buildHubServer } = require('../dist/hub.js');
const connectorId = 'ce845768-e07d-4387-a1ad-4eb25d134749';
for (const manageCategories of [false, true]) {
  const hub = buildHubServer({ grantId: 'grant', userId: 'user', manageCategories });
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await hub.connect(b);
  await client.connect(a);
  try {
    const target = { mcp: 'plugway/admin', tool: 'update_connector_category' };
    const lookup = await client.callTool({ name: 'list_mcp_tools', arguments: target });
    assert.equal(!lookup.isError, manageCategories);
    const call = (category) => client.callTool({ name: 'call_mcp_tool', arguments: { ...target, arguments: { connectorId, category } } });
    assert.ok((await call('  ')).isError);
    assert.equal(!(await call(' Dados ')).isError, manageCategories);
  } finally {
    await client.close();
    await hub.close();
  }
}
assert.deepEqual(writes, [{ where: { id: connectorId }, data: { category: 'Dados' } }]);
