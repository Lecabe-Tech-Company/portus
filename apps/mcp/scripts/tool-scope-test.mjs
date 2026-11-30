// Testes de escopo granular por tool (AccessGrantInstallation.allowedTools) no hub MCP.
// Uso: npm run build -w @plugway/core -w @plugway/mcp && node apps/mcp/scripts/tool-scope-test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.DATABASE_URL ??= 'postgresql://x:x@localhost:5432/x';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.ENCRYPTION_KEY ??= '0'.repeat(64);
process.env.RUNNER_SHARED_SECRET ??= 'x';

const { parseAllowedTools, isToolAllowed, filterAllowedTools } = require('../dist/hub.js');
const { intersectEndpointIds } = require('@plugway/core');

const tools = [
  { name: 'list_issues', description: 'Lista issues', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  { name: 'get_issue', description: 'Detalha issue', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  { name: 'create_issue', description: 'Cria issue', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
  { name: 'delete_issue', description: 'Apaga issue', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
];

// 1. null / undefined = todas as tools liberadas (compatível com credenciais existentes e tools futuras)
assert.equal(parseAllowedTools(null), null);
assert.equal(parseAllowedTools(undefined), null);
assert.equal(isToolAllowed(null, 'delete_issue'), true);
assert.equal(filterAllowedTools(tools, null).length, 4);

// 2. Lista específica = apenas as tools listadas ficam visíveis e executáveis
const readOnly = parseAllowedTools(['list_issues', 'get_issue', 123, '']);
assert.deepEqual(readOnly, ['list_issues', 'get_issue']);
assert.equal(isToolAllowed(readOnly, 'list_issues'), true);
assert.equal(isToolAllowed(readOnly, 'get_issue'), true);
assert.equal(isToolAllowed(readOnly, 'create_issue'), false);
assert.equal(isToolAllowed(readOnly, 'delete_issue'), false);
assert.deepEqual(
  filterAllowedTools(tools, readOnly).map((t) => t.name),
  ['list_issues', 'get_issue'],
);

// 3. Array vazio = nenhuma tool liberada
const none = parseAllowedTools([]);
assert.deepEqual(none, []);
assert.equal(isToolAllowed(none, 'list_issues'), false);
assert.deepEqual(filterAllowedTools(tools, none), []);

// 4. Interseção de endpoints REST entre instalação e credencial
assert.equal(intersectEndpointIds(null, null), null);
assert.deepEqual(intersectEndpointIds(['a', 'b'], null), ['a', 'b']);
assert.deepEqual(intersectEndpointIds(null, ['b', 'c']), ['b', 'c']);
assert.deepEqual(intersectEndpointIds(['a', 'b'], ['b', 'c']), ['b']);
assert.deepEqual(intersectEndpointIds(['a', 'b'], []), []);
assert.deepEqual(intersectEndpointIds(null, []), []);

console.log('TODOS OS TESTES DE ESCOPO POR TOOL E ENDPOINT REST PASSARAM');
