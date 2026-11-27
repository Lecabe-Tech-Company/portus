// Teste do adaptador de gateway aninhado + aceite do feedback v2 (sem rede: caller falso
// que responde no formato real do gateway Renew IT).
// Uso: npm run build -w packages/core -w apps/mcp && node apps/mcp/scripts/gateway-test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
process.env.DATABASE_URL ??= 'postgresql://x:x@localhost:5432/x';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.ENCRYPTION_KEY ??= '0'.repeat(64);
process.env.RUNNER_SHARED_SECRET ??= 'x';
const { expandGateway } = require('@plugway/core');
const { rankTools } = require('../dist/hub.js');
const { embedder, warmup } = require('../dist/semantic.js');

const inner = [
  ['list_products', 'Lista produtos (equipamentos rastreados um a um) por dados de identificação: tipo de hardware, fabricante, modelo, número de série, código de barras e código do pedido comercial, com paginação obrigatória. Só lê.', false],
  ['get_product', 'Abre a ficha de um produto (equipamento rastreado um a um) achado por id, código de barras ou número de série exatos. Só lê.', false],
  ['list_skus', 'Lista SKUs de equipamentos cadastrados com paginação obrigatória, modelo, tipo de hardware e classificações. Somente leitura.', false],
  ['list_models', 'Lista modelos de equipamentos com fabricante, tipo, categoria de compatibilidade e especificações técnicas. Somente leitura.', false],
  ['list_stock_movements', 'Lista todos os movimentos de estoque de um stockable com rastreio completo. Somente leitura.', false],
  ['list_storages', 'Lista depósitos físicos e lógicos de estoque com resumo consolidado de saldos. Somente leitura.', false],
  ['list_support_tickets', 'Lista chamados do suporte com filtros por status, código, título, solicitante, responsável. Só lê.', false],
  ['list_users', 'Lista usuários do sistema por nome ou setor, com paginação obrigatória. Só lê.', false],
  ['create_ticket', 'Abre um chamado no suporte.', true],
];
const listSchema = { type: 'object', required: ['page', 'per_page'], properties: { page: { type: 'integer' }, per_page: { type: 'integer' } } };
const calls = [];
const fakeCall = async (_inst, name, args) => {
  calls.push(name);
  const text = (v) => ({ content: [{ type: 'text', text: JSON.stringify(v) }] });
  if (name === 'list_mcp_tools') return text({ tools: [...inner.map(([n, d]) => ({ name: n, description: d })), { name: 'call_mcp_tool', description: 'x' }] });
  if (name === 'show_mcp_tool_instructions') {
    const t = inner.find(([n]) => n === args.tool);
    if (args.tool === 'list_users') return { content: [{ type: 'text', text: 'erro' }], isError: true }; // sem info
    return text({ name: t[0], description: t[1], instructions: 'Obrigatórios: page e per_page.', changes_data: t[2], arguments: listSchema });
  }
  throw new Error('inesperado ' + name);
};
const gw = (n) => ({ name: n, description: n, inputSchema: { type: 'object' } });

// 1. Adaptador
const expanded = await expandGateway({}, [gw('list_mcp_tools'), gw('show_mcp_tool_instructions'), gw('call_mcp_tool')], fakeCall);
assert.equal(expanded.length, inner.length, 'tools finais substituem as 3 do gateway');
assert.ok(!expanded.some((t) => t.name === 'call_mcp_tool'), 'gateway não se lista de novo (sem recursão)');
const lp = expanded.find((t) => t.name === 'list_products');
assert.equal(lp.via, 'gateway');
assert.deepEqual(lp.inputSchema.required, ['page', 'per_page']);
assert.equal(lp.annotations.readOnlyHint, true);
assert.equal(expanded.find((t) => t.name === 'create_ticket').annotations.readOnlyHint, false, 'escrita fica marcada como escrita');
assert.equal(expanded.find((t) => t.name === 'list_users').annotations.readOnlyHint, false, 'sem info: não afirma só leitura');
console.log('OK adaptador:', expanded.length, 'tools finais,', calls.length, 'chamadas ao gateway');

// 2. Contrato quebrado: mantém as originais
const broken = await expandGateway({}, [gw('list_mcp_tools'), gw('show_mcp_tool_instructions'), gw('call_mcp_tool')], async () => ({ content: [{ type: 'text', text: 'não é json' }] }));
assert.equal(broken.length, 3);
// Não-gateway: intocado
const plain = await expandGateway({}, [gw('call_mcp_tool'), gw('echo')], fakeCall);
assert.equal(plain.length, 2);
console.log('OK fallback e não-gateway');

// 3. Aceite de ranking do feedback v2
warmup();
const t0 = Date.now();
while (!embedder() && Date.now() - t0 < 120_000) await new Promise((r) => setTimeout(r, 200));
const T = (name, description) => ({ name, description, inputSchema: { type: 'object' } });
const pool = [
  { id: '1', slug: 'renew-it-prod', name: 'Renew IT Produção', status: 'ok', description: 'ERP de equipamentos e estoque', tools: expanded },
  { id: '2', slug: 'scripta', name: 'Scripta', status: 'ok', description: 'Documentação viva de projeto', tools: [
    T('docs_briefing', 'Briefing do projeto: instruções do dono, topics, documentos críticos e avisos'),
    T('docs_list_folders', 'Lista as pastas de documentos do projeto'),
    T('docs_search', 'Busca documentos por pergunta ou palavras'),
    T('docs_list_documents', 'Lista documentos cadastrados no projeto'),
  ] },
];
const top = async (q, p = pool, n = 3) => (await rankTools(p, q, n)).map((r) => `${r.e.slug}/${r.t.name}`);
const a = await top('Listar produtos e equipamentos cadastrados no Renew IT');
console.log('busca geral ->', a.join(', '));
assert.equal(a[0], 'renew-it-prod/list_products', 'list_products em 1º');
const b = await top('listar equipamentos cadastrados', [pool[0]]);
console.log('busca com mcp ->', b.join(', '));
// Ambíguo de verdade: list_skus diz literalmente "equipamentos cadastrados". Exige top-2.
assert.ok(b.slice(0, 2).includes('renew-it-prod/list_products'));
assert.ok(b.every((x) => x.startsWith('renew-it-prod/')), 'filtro mcp antes do ranking');
console.log('\nTODOS OS TESTES PASSARAM');
process.exit(0);
