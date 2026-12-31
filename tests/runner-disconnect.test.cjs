const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { RunnerSandboxUnavailableError } = require('@plugway/shared');

test('RN-SBX-02: a closed connector gets no request and is not reported as a sandbox outage', async (t) => {
  const priorEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  t.after(() => {
    if (priorEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorEnv;
  });
  const { startSandboxMonitor } = require('../apps/runner/dist/jail.js');
  const client = new Client({ name: 'plugway-runner', version: '1.0.0' });
  const connector = new Server({ name: 'pedidos', version: '1.0.0' }, { capabilities: { tools: {} } });
  const [clientTransport, connectorTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close();
    await connector.close();
  });
  await connector.connect(connectorTransport);
  await client.connect(clientTransport);
  await connector.close();

  const sandbox = startSandboxMonitor();
  let forwarded = false;
  await assert.rejects(sandbox.dispatch(client, () => {
    forwarded = true;
    return client.listTools();
  }), (err) => err instanceof Error && !(err instanceof RunnerSandboxUnavailableError));
  assert.equal(forwarded, false, 'dispatch must reject before sending to a closed connector');
});
