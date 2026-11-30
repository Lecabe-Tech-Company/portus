const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

function fakeMcp(onCall = () => {}) {
  const server = new McpServer({ name: 'baseline-fake', version: '1.0.0' });
  server.registerTool('echo_fixture', {
    description: 'Echo synthetic input',
    inputSchema: { message: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ message }) => {
    onCall();
    return { content: [{ type: 'text', text: message }] };
  });
  return server;
}
module.exports = { fakeMcp };
if (require.main === module) {
  fakeMcp().connect(new StdioServerTransport()).catch(() => { process.exitCode = 1; });
}
