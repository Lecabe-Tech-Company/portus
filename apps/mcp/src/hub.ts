import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  CALL_TIMEOUT_MS,
  NeedsAuthError,
  builtinToolsFor,
  callUpstreamTool,
  countTokens,
  resultText,
  env,
  loadInstallation,
  prisma,
  refreshToolCache,
  type CachedTool,
  type CallStatus,
} from '@plugway/core';
import { cosine, embedder, queryText, toolText, toolVectors } from './semantic';

export const INSTRUCTIONS = `Plugway é um hub de MCPs e APIs REST. Em vez de expor centenas de tools, ele expõe duas:
1. list_mcp_tools: descubra tools. Passe "query" com a intenção (ex.: "criar issue no github" ou "consultar pedido na api") e receba as tools mais relevantes, já com inputSchema. Sem argumentos, lista só os MCPs liberados. Com "mcp", lista as tools daquele MCP.
2. call_mcp_tool: executa uma tool de um MCP (ou um endpoint REST via Plugway REST): { mcp, tool, arguments }.
Fluxo recomendado (2 chamadas): list_mcp_tools({ query }) -> call_mcp_tool.
Cada tool vem com read_only (true = só lê). Erros de call_mcp_tool trazem trace_id para suporte.
MCPs que são gateways (têm o próprio catálogo) já aparecem com as tools finais: chame-as direto pelo nome.
Para endpoints REST salvos no Plugway (MCP "plugway-rest"), use get_api_endpoint({ slug }) para conferir urlParams, inputSchema e outputSchema, e call_api_endpoint({ slug, params, pathParams, query, body, headers }) para executar.`;

export interface ScopeEntry {
  id: string;
  slug: string;
  name: string;
  transport: string;
  status: string;
  description: string;
  tools: CachedTool[];
  /** null = todas as tools liberadas; array = apenas as tools listadas. */
  allowedTools: string[] | null;
  /** null = todos os endpoints REST da instalação; array = apenas os IDs listados (builtin). */
  allowedEndpoints: string[] | null;
}

export function parseAllowedTools(raw: unknown): string[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw)) return null;
  return raw.filter((t): t is string => typeof t === 'string' && t.length > 0);
}

export function isToolAllowed(allowedTools: string[] | null | undefined, toolName: string): boolean {
  if (allowedTools == null) return true;
  return allowedTools.includes(toolName);
}

export function filterAllowedTools(tools: CachedTool[], allowedTools: string[] | null | undefined): CachedTool[] {
  if (allowedTools == null) return tools;
  const set = new Set(allowedTools);
  return tools.filter((t) => set.has(t.name));
}

const CATEGORY_TOOL = 'update_connector_category';
const categoryInput = z.object({ connectorId: z.string().uuid(), category: z.string().trim().min(1).max(80) });

async function scope(grantId: string, manageCategories = false): Promise<ScopeEntry[]> {
  const rows = await prisma.accessGrantInstallation.findMany({
    where: { grantId },
    include: { installation: { include: { toolCache: true, template: { select: { description: true } } } } },
  });
  const entries: ScopeEntry[] = await Promise.all(
    rows.map(async ({ installation: i, allowedTools: rawAllowed, allowedEndpoints: rawEndpoints }) => {
      const allowedTools = parseAllowedTools(rawAllowed);
      const allowedEndpoints = i.transport === 'builtin' ? parseAllowedTools(rawEndpoints) : null;
      // Quando a credencial restringe endpoints REST, monta as descrições/instruções só com os liberados (sem vazar slugs bloqueados).
      const cached =
        i.transport === 'builtin' && allowedEndpoints !== null
          ? await builtinToolsFor(i, allowedEndpoints)
          : ((i.toolCache?.tools as CachedTool[] | undefined) ?? []);
      return {
        id: i.id,
        slug: i.slug,
        name: i.name,
        transport: i.transport,
        status: i.status,
        description: i.template?.description ?? '',
        tools: filterAllowedTools(cached, allowedTools),
        allowedTools,
        allowedEndpoints,
      };
    }),
  );
  if (manageCategories) {
    entries.push({
      id: '', slug: 'plugway/admin', name: 'Plugway Admin', description: 'Administração do catálogo',
      transport: 'admin', status: 'ok', allowedTools: [CATEGORY_TOOL], allowedEndpoints: null,
      tools: [{
        name: CATEGORY_TOOL, description: 'Altera a categoria de um conector pelo UUID do template do catálogo.',
        inputSchema: { type: 'object', required: ['connectorId', 'category'], properties: {
          connectorId: { type: 'string', format: 'uuid' }, category: { type: 'string', minLength: 1, maxLength: 80 },
        } },
      }],
    });
  }
  return entries.sort((a, b) => a.slug.localeCompare(b.slug));
}

function summary(text: string | undefined, max = 160) {
  if (!text) return '';
  const first = text.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

// JSON sem indentação: o leitor é um LLM, e espaços custam tokens.
function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

/** Acima disso a visão geral mostra só a contagem, não os nomes. */
const NAMES_IN_OVERVIEW = 25;
const DEFAULT_LIMIT = 3;
/** Ranking híbrido: similaridade de sentido (0..1) pesa SIM_WEIGHT; palavra-chave soma até KW_CAP. */
const SIM_WEIGHT = 20;
const KW_CAP = 10;
/** Similaridade normalizada mínima (0..1) para entrar sem nenhuma palavra em comum. */
const SIM_MIN = 0.5;

function norm(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Termos da busca (ignora palavras curtas), também quebrando snake/camel/kebab. */
function terms(q: string) {
  return [...new Set(norm(q).split(/[^a-z0-9]+/).filter((w) => w.length > 2))];
}

/**
 * Relevância de uma tool para a busca: termos no nome valem mais que na descrição;
 * nome/descrição do MCP ajudam a desempatar. 0 = não casa.
 */
function score(t: CachedTool, e: ScopeEntry, words: string[], raw: string) {
  const name = norm(t.name).replace(/[_-]+/g, ' ');
  const desc = norm(t.description ?? '');
  const ctx = norm(`${e.slug} ${e.name} ${e.description}`);
  let s = 0;
  let hit = 0;
  for (const w of words) {
    const stem = w.length > 5 ? w.slice(0, -2) : w; // "produtos" casa "produto"
    let m = 0;
    if (name.includes(stem)) m += 5;
    if (desc.includes(stem)) m += 2;
    if (ctx.includes(stem)) m += 1;
    if (m) hit++;
    s += m;
  }
  if (norm(t.name) === norm(raw.trim())) s += 20;
  // Busca que cita o MCP pelo nome/slug ("... no Renew IT") favorece as tools dele.
  const q = norm(raw);
  if (q.includes(norm(e.name)) || q.includes(norm(e.slug).replace(/-/g, ' ')) || q.includes(norm(e.slug))) s += 4;
  // Prefere tools que cobrem mais termos da busca.
  return hit ? s * (hit / words.length) : 0;
}

function fail(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

/** Ranking híbrido: sentido (embeddings) + palavra-chave. Sem modelo pronto, fica só a palavra-chave. */
/** Tool como o agente vê: identificador, efeito (read_only) e schema. */
function publicTool(e: ScopeEntry, t: CachedTool) {
  return {
    mcp: e.slug,
    tool: t.name,
    description: t.description,
    read_only: t.annotations?.readOnlyHint === true,
    ...(t.instructions ? { instructions: t.instructions } : {}),
    inputSchema: t.inputSchema,
  };
}

export async function rankTools(pool: ScopeEntry[], query: string, limit: number) {
  const words = terms(query);
  const all = pool.flatMap((e) => e.tools.map((t) => ({ e, t, kw: words.length ? score(t, e, words, query) : 0, sim: 0 })));
  const embed = embedder();
  if (embed && all.length) {
    try {
      const [q] = await embed([queryText(query.trim())]);
      const vecs = await toolVectors(embed, all.map((r) => toolText(r.e.name, r.t)));
      // Normaliza por consulta (mediana -> 0, melhor -> 1): cada modelo tem sua faixa de similaridade.
      const raw = vecs.map((v) => cosine(q, v));
      const sorted = [...raw].sort((x, y) => x - y);
      const median = sorted[Math.floor(sorted.length / 2)];
      const span = Math.max(sorted[sorted.length - 1] - median, 1e-6);
      all.forEach((r, i) => (r.sim = Math.max(0, (raw[i] - median) / span)));
    } catch (err) {
      console.error('[semantic] falha na busca, usando palavra-chave:', err instanceof Error ? err.message : err);
    }
  }
  return all
    .map((r) => ({ ...r, s: r.sim * SIM_WEIGHT + Math.min(r.kw, KW_CAP) }))
    .filter((r) => r.kw > 0 || r.sim >= SIM_MIN)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit);
}

type Discovery = { mcp?: string; tool?: string; query?: string; limit?: number };

/** Registra cada list_mcp_tools em Chamadas (discovery=true) com tokens de entrada/saída. */
function withDiscoveryLog(ctx: { grantId: string; userId: string }, fn: (input: Discovery) => Promise<CallToolResult>) {
  return async (input: Discovery): Promise<CallToolResult> => {
    const started = Date.now();
    const result = await fn(input);
    const inText = JSON.stringify(input);
    const outText = resultText(result);
    void prisma.callLog
      .create({
        data: {
          grantId: ctx.grantId,
          userId: ctx.userId,
          mcp: input.mcp ?? '*',
          tool: 'list_mcp_tools',
          discovery: true,
          status: result.isError ? 'tool_error' : 'ok',
          durationMs: Date.now() - started,
          requestBytes: Buffer.byteLength(inText),
          responseBytes: Buffer.byteLength(outText),
          inputTokens: countTokens(inText),
          outputTokens: countTokens(outText),
        },
      })
      .catch(() => undefined);
    return result;
  };
}

export function buildHubServer(ctx: { grantId: string; userId: string; manageCategories?: boolean }) {
  const server = new McpServer({ name: 'plugway', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'list_mcp_tools',
    {
      title: 'Listar tools dos MCPs',
      description:
        'Descobre tools dos MCPs liberados. Melhor caminho: passe "query" descrevendo a intenção (ex.: "listar produtos do estoque"); ' +
        'volta as tools mais relevantes de todos os MCPs, já com inputSchema, prontas para call_mcp_tool. ' +
        'Sem argumentos: só a lista de MCPs com contagem de tools. Com "mcp": lista compacta das tools dele; com "mcp" + "tool" (nome exato): schema e instruções.',
      inputSchema: {
        query: z.string().optional().describe('Intenção em linguagem natural; busca por sentido em todos os MCPs (ou só em "mcp"). Inclua também termos em inglês, pois a maioria das tools é descrita em inglês (ex.: "criar issue / create issue").'),
        mcp: z.string().optional().describe('Slug do MCP (ex.: "github"). Restringe a busca ou lista as tools dele.'),
        tool: z.string().optional().describe('Nome exato de uma tool dentro do MCP.'),
        limit: z.number().int().min(1).max(50).optional().describe(`Máximo de tools na busca (padrão ${DEFAULT_LIMIT}).`),
      },
      annotations: { readOnlyHint: true },
    },
    withDiscoveryLog(ctx, async ({ mcp, tool, query, limit }) => {
      const entries = await scope(ctx.grantId, ctx.manageCategories);
      if (!entries.length) return fail('Nenhum MCP liberado para esta credencial. Edite o escopo em Credenciais no Plugway.');

      const pool = mcp ? entries.filter((e) => e.slug === mcp) : entries;
      if (mcp && !pool.length) return fail(`MCP "${mcp}" não está liberado. Disponíveis: ${entries.map((e) => e.slug).join(', ')}`);

      if (query?.trim() && !tool) {
        const ranked = await rankTools(pool, query, limit ?? DEFAULT_LIMIT);
        if (!ranked.length) {
          return json({
            results: [],
            hint: 'Nada casou. Tente outras palavras, ou list_mcp_tools() para ver os MCPs.',
            mcps: pool.map((e) => ({ mcp: e.slug, name: e.name, description: summary(e.description, 120) })),
          });
        }
        return json({
          results: ranked.map(({ e, t }) => publicTool(e, t)),
          next: 'Chame call_mcp_tool({ mcp, tool, arguments }) seguindo o inputSchema.',
        });
      }

      if (!mcp) {
        return json({
          mcps: entries.map((e) => ({
            mcp: e.slug,
            name: e.name,
            status: e.status,
            ...(e.description ? { description: summary(e.description, 200) } : {}),
            tool_count: e.tools.length,
            ...(e.tools.length <= NAMES_IN_OVERVIEW ? { tools: e.tools.map((t) => t.name) } : {}),
          })),
          next: 'Use list_mcp_tools({ query: "<o que você quer fazer>" }) para receber as tools certas com schema.',
        });
      }

      const entry = pool[0];
      let tools = entry.tools;
      if (tool) tools = tools.filter((t) => t.name === tool);
      if (tool && !tools.length) return fail(`Tool "${tool}" não existe em "${mcp}". Use list_mcp_tools({ mcp: "${mcp}" }).`);
      if (tool) return json({ mcp: entry.slug, name: entry.name, status: entry.status, tools: tools.map((t) => publicTool(entry, t)) });
      // Só "mcp": lista compacta; o schema vem com "tool" ou "query" (evita dezenas de schemas de uma vez).
      return json({
        mcp: entry.slug,
        name: entry.name,
        status: entry.status,
        tools: tools.map((t) => ({ name: t.name, summary: summary(t.description), read_only: t.annotations?.readOnlyHint === true })),
        next: `Use list_mcp_tools({ mcp: "${entry.slug}", tool: "<nome>" }) para o inputSchema, ou "query" para buscar.`,
      });
    }),
  );

  server.registerTool(
    'call_mcp_tool',
    {
      title: 'Executar tool de um MCP',
      description: 'Executa uma tool de um MCP liberado. Leia o inputSchema com list_mcp_tools({ mcp }) antes.',
      inputSchema: {
        mcp: z.string().describe('Slug do MCP.'),
        tool: z.string().describe('Nome da tool.'),
        arguments: z.record(z.unknown()).optional().describe('Argumentos conforme o inputSchema da tool.'),
      },
      // Executor genérico: pode escrever, conforme a tool de destino (veja read_only no list_mcp_tools).
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    async ({ mcp, tool, arguments: args = {} }) => {
      const started = Date.now();
      // trace_id = id do registro em Chamadas: liga o erro que o agente vê ao log do Plugway.
      const traceId = randomUUID();
      const failT = (text: string) => fail(`${text} (trace_id: ${traceId})`);
      const inText = JSON.stringify({ mcp, tool, arguments: args });
      const requestBytes = Buffer.byteLength(inText);
      const inputTokens = countTokens(inText);
      const entries = await scope(ctx.grantId, ctx.manageCategories);
      const entry = entries.find((e) => e.slug === mcp);
      // Do not persist agent-supplied slug/tool as an execution identifier for REST.
      let loggedTool = entry?.transport === 'builtin'
        ? (['list_api_endpoints', 'get_api_endpoint', 'call_api_endpoint'].includes(tool) ? tool : 'call_api_endpoint')
        : tool;

      const log = (status: CallStatus, responseBytes: number, error?: string, outputTokens = 0) =>
        prisma.callLog
          .create({
            data: {
              id: traceId,
              grantId: ctx.grantId,
              installationId: entry?.id || null,
              userId: ctx.userId,
              mcp,
              tool: loggedTool,
              status,
              durationMs: Date.now() - started,
              requestBytes,
              responseBytes,
              inputTokens,
              outputTokens,
              error: error?.slice(0, 500),
            },
          })
          .catch(() => undefined);

      if (!entry) {
        await log('denied', 0, 'fora do escopo');
        return failT(`MCP "${mcp}" não está liberado para esta credencial.`);
      }
      if (!isToolAllowed(entry.allowedTools, tool)) {
        await log('denied', 0, 'tool fora do escopo');
        return failT(`Tool não está liberada para esta credencial no MCP "${entry.slug}".`);
      }
      if (entry.status === 'disabled') {
        await log('denied', 0, 'desativado');
        return failT(`MCP "${mcp}" está desativado no Plugway.`);
      }
      if (entry.status === 'needs_auth') {
        await log('upstream_error', 0, 'needs_auth');
        return failT(`MCP "${mcp}" precisa de autorização. Conecte em ${env.appUrl}/installations/${entry.id}`);
      }

      try {
        if (entry.transport === 'admin') {
          const parsed = categoryInput.safeParse(args);
          if (!parsed.success) {
            await log('tool_error', 0, 'argumentos inválidos');
            return failT('Informe connectorId (UUID) e category (1 a 80 caracteres).');
          }
          const { connectorId, category } = parsed.data;
          const updated = await prisma.template.updateMany({ where: { id: connectorId }, data: { category } });
          if (!updated.count) {
            await log('tool_error', 0, 'conector inexistente');
            return failT('Conector não encontrado.');
          }
          const result = json({ connectorId, category });
          const output = resultText(result);
          await log('ok', Buffer.byteLength(output), undefined, countTokens(output));
          return result;
        }
        const inst = await loadInstallation(entry.id);
        const builtinSignal = inst.transport === 'builtin' ? AbortSignal.timeout(CALL_TIMEOUT_MS) : undefined;
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
          if (!builtinSignal) timer = setTimeout(() => reject(new TimeoutError()), CALL_TIMEOUT_MS);
        });
        // Tool final de gateway aninhado: roteia pelo call_mcp_tool do upstream (mesma credencial).
        const target = entry.tools.find((t) => t.name === tool);
        const upstream = target?.via === 'gateway'
          ? callUpstreamTool(inst, 'call_mcp_tool', { tool, arguments: args })
          : callUpstreamTool(inst, tool, args, builtinSignal, entry.allowedEndpoints);
        const result = await Promise.race([upstream, timeout]).finally(() => clearTimeout(timer));
        const outText = resultText(result);
        const resolvedEndpoint = inst.transport === 'builtin' ? result._meta?.['plugway/endpoint'] : undefined;
        if (typeof resolvedEndpoint === 'string') loggedTool = `call_api_endpoint:${resolvedEndpoint}`;
        const restCode = inst.transport === 'builtin' && typeof result._meta?.['plugway/error_code'] === 'string'
          ? result._meta['plugway/error_code'] : undefined;
        await log(restCode === 'REST_TIMEOUT' ? 'timeout' : result.isError ? 'tool_error' : 'ok', Buffer.byteLength(outText), restCode, countTokens(outText));
        return { ...result, _meta: { ...result._meta, 'plugway/trace_id': traceId } };
      } catch (err) {
        if (entry.transport === 'admin') {
          await log('tool_error', 0, 'falha ao atualizar categoria');
          return failT('Falha ao atualizar categoria.');
        }
        if (err instanceof TimeoutError) {
          await log('timeout', 0, 'timeout');
          return failT(`A tool "${tool}" não respondeu em ${CALL_TIMEOUT_MS / 1000}s.`);
        }
        if (entry.transport === 'builtin') {
          await log('upstream_error', 0, 'UPSTREAM_ERROR');
          return failT('Falha na execução REST (UPSTREAM_ERROR).');
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (err instanceof NeedsAuthError) {
          await prisma.installation.update({ where: { id: entry.id }, data: { status: 'needs_auth', lastError: msg } }).catch(() => undefined);
          await log('upstream_error', 0, 'needs_auth');
          return failT(`MCP "${mcp}" precisa de nova autorização. Conecte em ${env.appUrl}/installations/${entry.id}`);
        }
        await log('upstream_error', 0, msg);
        // Falha de conexão: atualiza o status para o painel refletir.
        void refreshToolCache(entry.id).catch(() => undefined);
        return failT(`Erro ao chamar "${mcp}/${tool}": ${msg}`);
      }
    },
  );

  return server;
}

class TimeoutError extends Error {}
