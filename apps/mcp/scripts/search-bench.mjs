// Bancada de qualidade da busca do list_mcp_tools (palavra-chave vs híbrida).
// Uso: npm run build -w apps/mcp && node apps/mcp/scripts/search-bench.mjs
// SEMANTIC_SEARCH=off mede só a palavra-chave.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
process.env.DATABASE_URL ??= 'postgresql://x:x@localhost:5432/x';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.ENCRYPTION_KEY ??= '0'.repeat(64);
process.env.RUNNER_SHARED_SECRET ??= 'x';
const { rankTools } = require('../dist/hub.js');
const { embedder, warmup } = require('../dist/semantic.js');

const T = (name, description) => ({ name, description, inputSchema: { type: 'object' } });
const pool = [
  { slug: 'github', name: 'GitHub', description: 'Repositórios, issues e pull requests', tools: [
    T('create_issue', 'Create a new issue in a GitHub repository'),
    T('list_issues', 'List issues in a repository with filters'),
    T('create_pull_request', 'Create a new pull request'),
    T('merge_pull_request', 'Merge a pull request'),
    T('search_code', 'Search for code across GitHub repositories'),
    T('get_file_contents', 'Get the contents of a file or directory from a repository'),
    T('create_branch', 'Create a new branch in a repository'),
    T('list_commits', 'Get list of commits of a branch'),
  ] },
  { slug: 'gmail', name: 'Gmail', description: 'Email do Google', tools: [
    T('send_message', 'Send an email message to recipients'),
    T('search_threads', 'Search email threads using Gmail query syntax'),
    T('create_draft', 'Create a draft email'),
    T('trash_message', 'Move a message to trash'),
    T('create_label', 'Create a new label'),
  ] },
  { slug: 'renew-it', name: 'Renew IT', description: 'ERP de equipamentos e estoque', tools: [
    T('list_products', 'Lista produtos cadastrados com paginação'),
    T('get_product', 'Detalhes de um produto pelo id'),
    T('list_stock_movements', 'Movimentações de entrada e saída de estoque'),
    T('create_service_order', 'Abre uma ordem de serviço para manutenção de equipamento'),
    T('list_customers', 'Lista clientes'),
    T('get_invoice', 'Consulta nota fiscal emitida'),
  ] },
  { slug: 'notion', name: 'Notion', description: 'Docs e wikis', tools: [
    T('notion-search', 'Search pages and databases in the workspace'),
    T('notion-create-pages', 'Create new pages'),
    T('notion-update-page', 'Update page properties or content'),
    T('notion-create-comment', 'Add a comment to a page'),
  ] },
  { slug: 'timetracking', name: 'Time Tracking', description: 'Controle de horas', tools: [
    T('start_timer', 'Start a time tracking timer for a task'),
    T('pause_timer', 'Pause the running timer'),
    T('list_trackings', 'List time entries in a period'),
  ] },
  { slug: 'context7', name: 'Context7', description: 'Documentação de bibliotecas', tools: [
    T('resolve-library-id', 'Resolves a package name to a Context7 library ID'),
    T('get-library-docs', 'Fetches up-to-date documentation for a library'),
  ] },
  { slug: 'everything', name: 'Everything', description: 'Servidor de teste', tools: [
    T('echo', 'Echoes back the input'),
    T('add', 'Adds two numbers'),
    T('getTinyImage', 'Returns the MCP_TINY_IMAGE'),
    T('longRunningOperation', 'Demonstrates a long running operation with progress updates'),
  ] },
  { slug: 'weather', name: 'Weather', description: 'Clima', tools: [
    T('get_forecast', 'Get weather forecast for a location'),
    T('get_alerts', 'Get weather alerts for a US state'),
  ] },
];

// [busca, mcp/tool esperado]
const cases = [
  ['abrir um chamado de bug no repositório', 'github/create_issue'],
  ['juntar o PR na main', 'github/merge_pull_request'],
  ['procurar uma função no código', 'github/search_code'],
  ['ler o conteúdo de um arquivo do repo', 'github/get_file_contents'],
  ['histórico de alterações da branch', 'github/list_commits'],
  ['mandar um email para o cliente', 'gmail/send_message'],
  ['escrever rascunho de email', 'gmail/create_draft'],
  ['apagar mensagem', 'gmail/trash_message'],
  ['encontrar conversas antigas na caixa de entrada', 'gmail/search_threads'],
  ['listar equipamentos cadastrados no Renew IT', 'renew-it/list_products'],
  ['quanto entrou e saiu do estoque', 'renew-it/list_stock_movements'],
  ['agendar manutenção de uma máquina', 'renew-it/create_service_order'],
  ['ver nota fiscal', 'renew-it/get_invoice'],
  ['show me all customers', 'renew-it/list_customers'],
  ['achar uma página na wiki', 'notion/notion-search'],
  ['escrever um documento novo no notion', 'notion/notion-create-pages'],
  ['comentar numa página', 'notion/notion-create-comment'],
  ['começar a contar horas da tarefa', 'timetracking/start_timer'],
  ['parar o cronômetro', 'timetracking/pause_timer'],
  ['documentação atualizada do react', 'context7/get-library-docs'],
  ['somar dois números', 'everything/add'],
  ['repetir o texto que eu mandar', 'everything/echo'],
  ['vai chover amanhã em são paulo?', 'weather/get_forecast'],
  ['criar ramificação nova', 'github/create_branch'],
];

if (process.env.SEMANTIC_SEARCH !== 'off') {
  warmup();
  const t0 = Date.now();
  while (!embedder() && Date.now() - t0 < 300_000) await new Promise((r) => setTimeout(r, 200));
  console.log(embedder() ? `modelo pronto em ${Date.now() - t0}ms` : 'modelo NÃO carregou');
}

// Como um agente escreve seguindo a descrição da tool: intenção + palavras-chave em inglês.
const EN = {
  'abrir um chamado de bug no repositório': 'report a bug, open a new issue',
  'juntar o PR na main': 'merge pull request into main',
  'procurar uma função no código': 'search code for a function',
  'ler o conteúdo de um arquivo do repo': 'read file contents from repository',
  'histórico de alterações da branch': 'commit history of a branch',
  'mandar um email para o cliente': 'send email to customer',
  'escrever rascunho de email': 'write a draft email',
  'apagar mensagem': 'delete email message',
  'encontrar conversas antigas na caixa de entrada': 'search old email threads in inbox',
  'listar equipamentos cadastrados no Renew IT': 'list registered equipment products',
  'quanto entrou e saiu do estoque': 'stock movements in and out',
  'agendar manutenção de uma máquina': 'schedule equipment maintenance service order',
  'ver nota fiscal': 'get invoice',
  'achar uma página na wiki': 'search wiki pages',
  'escrever um documento novo no notion': 'create new notion page',
  'comentar numa página': 'comment on a page',
  'começar a contar horas da tarefa': 'start time tracking timer',
  'parar o cronômetro': 'pause stop timer',
  'documentação atualizada do react': 'up-to-date react library documentation',
  'somar dois números': 'add two numbers',
  'repetir o texto que eu mandar': 'echo back text',
  'vai chover amanhã em são paulo?': 'weather forecast tomorrow',
  'criar ramificação nova': 'create new branch',
};
const run = process.env.BENCH === 'en' ? cases.map(([q, w]) => [EN[q] ?? q, w]) : cases;

let top1 = 0, top3 = 0, top5 = 0;
const t1 = Date.now();
for (const [q, want] of run) {
  const r5 = (await rankTools(pool, q, 5)).map((x) => `${x.e.slug}/${x.t.name}`);
  if (r5.includes(want)) top5++;
  const r = r5.slice(0, 3);
  if (r[0] === want) top1++;
  if (r.includes(want)) top3++;
  console.log(`${r[0] === want ? 'OK ' : r.includes(want) ? '~3 ' : 'ERR'} ${q} -> ${r.join(', ') || '(nada)'}${r[0] === want ? '' : `   [quer ${want}]`}`);
}
console.log(`\ntop1 ${top1}/${cases.length} · top3 ${top3}/${cases.length} · ${((Date.now() - t1) / cases.length).toFixed(0)}ms/busca`);
process.exit(0);
