import { isUtf8 } from 'node:buffer';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  CALL_TIMEOUT_MS,
  agentUsage,
  authorizedSkill, authorizedSkillArtifact, publishedSkills, randomToken, sha256,
  listSkillFiles, getSkillFile, getSkillFileMetadata, SkillFileError, type SkillArtifact, type SkillAccess,
  headSkillObject, isSkillR2Enabled, presignSkillDownload,
  logUpstreamError,
  publicUpstreamError,
  publicUpstreamErrorText,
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
  type ResponseFileStore,
} from '@plugway/core';
import { cosine, embedder, queryText, toolText, toolVectors } from './semantic';
import {
  ADMIN_CACHED_TOOLS,
  ADMIN_INSTRUCTIONS_ADDENDUM,
  PLUGWAY_ADMIN_DESCRIPTION,
  PLUGWAY_ADMIN_NAME,
  PLUGWAY_ADMIN_SLUG,
  callAdminTool,
} from './admin-tools';

export const INSTRUCTIONS = `Plugway é um hub de MCPs e APIs REST. Para encontrar uma skill pelo nome, alias ou intenção, consulte search_skills em cada novo pedido, mesmo em conversas já abertas. Leia somente a skill escolhida com read_skill e mantenha revisionId ao ler referências ou preparar downloads. Para explorar os arquivos de uma distribuição autorizada, use read_skill com listFiles e depois file. Use prepare_skill_download para obter o ZIP ou, com file, um único arquivo para o projeto. Para ferramentas dos MCPs e APIs REST:
1. list_mcp_tools: descubra tools. Passe "query" com a intenção (ex.: "criar issue no github" ou "consultar pedido na api") e receba as tools mais relevantes, já com inputSchema. Sem argumentos, lista só os MCPs liberados. Com "mcp", lista as tools daquele MCP.
2. call_mcp_tool: executa uma tool de um MCP (ou um endpoint REST via Plugway REST): { mcp, tool, arguments }.
Fluxo recomendado (2 chamadas): list_mcp_tools({ query }) -> call_mcp_tool.
Cada tool vem com read_only (true = só lê). Erros de call_mcp_tool trazem trace_id para suporte.
MCPs que são gateways (têm o próprio catálogo) já aparecem com as tools finais: chame-as direto pelo nome.
Para importar um plugin nativo completo no projeto ou cliente, use import_plugin para descobrir a revisão publicada, baixar o ZIP integral e seguir o plano do cliente escolhido no terminal local.
Para endpoints REST salvos no Plugway (MCP "plugway-rest"), use get_api_endpoint({ slug }) para conferir urlParams, inputSchema e outputSchema, e call_api_endpoint({ slug, params, pathParams, query, body, headers }) para executar. Áudio, imagem e outros arquivos grandes da resposta vêm como link temporário em fileUrl, já decodificados: baixe com GET.`;

export interface ScopeEntry {
  id: string;
  slug: string;
  name: string;
  transport: string;
  status: string;
  description: string;
  /** usageGuide do template (OC-02): só em list_mcp_tools({ mcp }). */
  usageGuide?: string | null;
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

async function scope(grantId: string, includeAdmin = false): Promise<ScopeEntry[]> {
  const rows = await prisma.accessGrantInstallation.findMany({
    where: { grantId },
    include: { installation: { include: { toolCache: true, template: { select: { description: true, usageGuide: true } } } } },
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
        usageGuide: i.template?.usageGuide ?? null,
        tools: filterAllowedTools(cached, allowedTools),
        allowedTools,
        allowedEndpoints,
      };
    }),
  );
  if (includeAdmin) {
    entries.push({
      id: PLUGWAY_ADMIN_SLUG,
      slug: PLUGWAY_ADMIN_SLUG,
      name: PLUGWAY_ADMIN_NAME,
      transport: 'admin',
      status: 'ok',
      description: PLUGWAY_ADMIN_DESCRIPTION,
      tools: ADMIN_CACHED_TOOLS,
      allowedTools: null,
      allowedEndpoints: null,
    });
  }
  return entries.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Instalação que precisa de nova autorização: link direto para reconectar (RN-OC-014). */
function reconnect(e: ScopeEntry) {
  return e.status === 'needs_auth' && e.transport !== 'admin' ? { reconnectUrl: `${env.appUrl}/installations/${e.id}` } : {};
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

type SkillReadKind = 'skill' | 'reference' | 'files' | 'file';

function skillRead(kind: SkillReadKind, value: Record<string, unknown>): CallToolResult {
  return { ...json(value), isError: false, structuredContent: { ok: true, kind, ...value } };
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

function fail(text: string, status?: 'denied'): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true, ...(status ? { _meta: { 'plugway/status': status } } : {}) };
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
      const median = sorted[sorted.length === 2 ? 0 : Math.floor(sorted.length / 2)];
      const span = sorted[sorted.length - 1] - median;
      // Uma única skill liberada não tem outra candidata para normalizar por consulta.
      all.forEach((r, i) => (r.sim = span < 1e-6 ? Math.max(0, raw[i]) : Math.max(0, (raw[i] - median) / span)));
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

type HubOperation = 'list_mcp_tools' | 'search_skills' | 'read_skill' | 'prepare_skill_download' | 'import_plugin';

function withHubLog<T extends object>(
  ctx: { grantId: string; userId: string }, tool: HubOperation, fn: (input: T) => Promise<CallToolResult>,
) {
  return async (input: T): Promise<CallToolResult> => {
    const started = Date.now();
    const traceId = randomUUID();
    let result: CallToolResult;
    let status: CallStatus;
    try {
      result = await fn(input);
      status = result._meta?.['plugway/status'] === 'denied' ? 'denied' : result.isError ? 'tool_error' : 'ok';
    } catch (error) {
      if (error instanceof SkillFileError) {
        result = fail(error.message);
        status = error.code === 'UNAVAILABLE' || error.code === 'BUSY' ? 'upstream_error' : 'tool_error';
      } else {
        result = fail('Serviço temporariamente indisponível.');
        status = 'upstream_error';
      }
    }
    if (tool === 'read_skill' && result.isError) {
      const { skillId, revisionId } = input as { skillId: string; revisionId: string };
      const message = result.content[0];
      result.structuredContent = { ok: false, kind: 'error', skillId, revisionId, code: status,
        error: message?.type === 'text' ? message.text : 'Falha ao ler a skill.' };
    }
    const inText = JSON.stringify(input);
    const outText = resultText(result);
    await prisma.callLog.create({
      data: {
        id: traceId, grantId: ctx.grantId, userId: ctx.userId,
        mcp: tool === 'list_mcp_tools' ? (input as { mcp?: string }).mcp ?? '*' : 'plugway-skills',
        tool, discovery: tool === 'list_mcp_tools' || tool === 'search_skills' || (tool === 'import_plugin' && !('pluginId' in input)), status,
        durationMs: Date.now() - started, requestBytes: Buffer.byteLength(inText), responseBytes: Buffer.byteLength(outText),
        inputTokens: countTokens(inText), outputTokens: countTokens(outText),
      },
    }).catch(() => undefined);
    return { ...result, _meta: { ...result._meta, 'plugway/trace_id': traceId } };
  };
}

const skillVariant = {
  client: z.enum(['codex', 'claude-code']).optional(),
  platform: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
  arch: z.string().regex(/^[a-z0-9_-]{1,20}$/).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional().describe('SHA-256 do ZIP da variante.'),
};
const filePath = z.string().min(1).max(1024).optional().describe('Caminho dentro da distribuição conforme listFiles, ou nome do arquivo se for único.');

function publicVariants(artifacts: SkillArtifact[], key: string) {
  return artifacts.filter(a => a.skillKeys.includes(key)).map(({ client, platform, filename, sha256, requiresInstaller }) =>
    ({ client, platform, filename, sha256, requiresInstaller }));
}

async function resolveDistribution(ctx: SkillAccess, skillId: string, revisionId: string, variant: Parameters<typeof authorizedSkillArtifact>[3]) {
  const found = await authorizedSkillArtifact(ctx, skillId, revisionId, variant);
  if (!found) {
    const skill = await authorizedSkill(ctx, skillId, revisionId);
    if (!skill) return { error: fail('Skill ou revisão indisponível para esta credencial.', 'denied') };
    return { error: fail('Escolha o sha256 de uma variante disponível: ' + JSON.stringify(publicVariants(skill.artifacts, skill.skill.key))) };
  }
  if (found.missing.length) return { error: fail('A distribuição compartilhada exige acesso às skills: ' + found.missing.join(', '), 'denied') };
  return { found };
}

async function distributionLink(redis: Pick<Redis, 'set'> | undefined, ctx: SkillAccess, ids: { skillId: string; revisionId: string },
  artifact: SkillArtifact, file?: string, downloadName = 'skill.zip') {
  const validity = 300;
  const expiresAt = new Date(Date.now() + validity * 1000).toISOString();
  if (!file && isSkillR2Enabled()) {
    const head = await headSkillObject(artifact.filename).catch(() => null);
    if (head && head.size === artifact.size) {
      return { expiresAt, url: presignSkillDownload(artifact.filename, { expiresSec: validity, downloadName, contentType: 'application/zip' }) };
    }
  }
  if (!redis) return null;
  const ticket = (file ? 'f_' : '') + randomToken(32);
  await redis.set('skill:download:' + sha256(ticket), JSON.stringify({
    grantId: ctx.grantId, userId: ctx.userId, ...ids, sha256: artifact.sha256, ...(file && { file }),
  }), 'EX', validity);
  return { expiresAt, url: new URL('/api/skills/download/' + ticket, env.appUrl).href };
}

function windowsPreparation(url: string, digest: string, packageId: string, revisionId: string, variant: string) {
  return {
    url: new URL('/skills/prepare-windows.ps1', env.appUrl).href,
    sha256: 'f2c67bbe044d489bac44a835e0070355f089662b4431ae23ca3dd6e2ad5763f2',
    arguments: { Url: url, Sha256: digest, SkillFolder: packageId, Revision: revisionId, Variant: variant },
    usage: 'Salve o script em arquivo temporário, confira o SHA-256 com Get-FileHash e execute o arquivo com os argumentos fornecidos a partir da raiz do projeto. A saída contém o caminho da cópia verificada para os passos de instalação.',
  };
}

const archivePreparation = 'Baixe no terminal do projeto e verifique tamanho e SHA-256 antes de extrair. Rejeite caminhos absolutos, travessia e links. Extraia em diretório temporário dentro do workspace, preservando caminhos e permissões. Valide os arquivos contra .plugway-manifest.json do ZIP verificado, inclusive arquivos extras, antes de publicar ou reutilizar a cópia. Identifique a cópia por revisão e hash. Mantenha planos e configurações fora dela. Execute o instalador somente a pedido do usuário e informe limitações locais.';

const MAX_FILE_CHUNK = 32 * 1024;

function containsBinaryControls(bytes: Buffer) {
  for (let index = 0; index < bytes.length; index++) {
    const b = bytes[index];
    if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0c && b !== 0x0d) || b === 0x7f) return true;
  }
  return false;
}

export function buildHubServer(ctx: { grantId: string; userId: string; role?: 'user' | 'admin'; allowAdminTools?: boolean }, redis?: Pick<Redis, 'set'>, fileStore?: ResponseFileStore) {
  const isAdmin = ctx.role === 'admin' && ctx.allowAdminTools === true;
  const server = new McpServer(
    { name: 'plugway', version: '0.1.0' },
    { instructions: isAdmin ? `${INSTRUCTIONS}${ADMIN_INSTRUCTIONS_ADDENDUM}` : INSTRUCTIONS },
  );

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
    withHubLog(ctx, 'list_mcp_tools', async ({ mcp, tool, query, limit }) => {
      const entries = await scope(ctx.grantId, isAdmin);
      if (!entries.length) {
        return fail('Nenhum MCP liberado para esta credencial. Edite o escopo em Credenciais no Plugway.');
      }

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
            ...reconnect(e),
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
      if (tool) return json({ mcp: entry.slug, name: entry.name, status: entry.status, ...reconnect(entry), tools: tools.map((t) => publicTool(entry, t)) });
      // Só "mcp": lista compacta; o schema vem com "tool" ou "query" (evita dezenas de schemas de uma vez).
      // O guia de uso do autor vem só aqui (RN-OC-014), delimitado e marcado como dado.
      const usage = agentUsage(entry.usageGuide);
      return json({
        mcp: entry.slug,
        name: entry.name,
        status: entry.status,
        ...reconnect(entry),
        ...(usage ? { usage } : {}),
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
      const entries = await scope(ctx.grantId, isAdmin);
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
              installationId: entry && entry.transport !== 'admin' ? entry.id : null,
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

      if (entry.transport === 'admin') {
        const result = await callAdminTool(ctx, tool, args);
        const outText = resultText(result);
        const isDenied = Boolean(result.isError && /^Acesso negado:/i.test(outText));
        await log(
          isDenied ? 'denied' : result.isError ? 'tool_error' : 'ok',
          Buffer.byteLength(outText),
          result.isError ? outText : undefined,
          countTokens(outText),
        );
        return { ...result, _meta: { ...result._meta, 'plugway/trace_id': traceId } };
      }

      try {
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
          : callUpstreamTool(inst, tool, args, builtinSignal, entry.allowedEndpoints, fileStore);
        const result = await Promise.race([upstream, timeout]).finally(() => clearTimeout(timer));
        const outText = resultText(result);
        const resolvedEndpoint = inst.transport === 'builtin' ? result._meta?.['plugway/endpoint'] : undefined;
        if (typeof resolvedEndpoint === 'string') loggedTool = `call_api_endpoint:${resolvedEndpoint}`;
        const restCode = inst.transport === 'builtin' && typeof result._meta?.['plugway/error_code'] === 'string'
          ? result._meta['plugway/error_code'] : undefined;
        await log(restCode === 'REST_TIMEOUT' ? 'timeout' : result.isError ? 'tool_error' : 'ok', Buffer.byteLength(outText), restCode, countTokens(outText));
        return { ...result, _meta: { ...result._meta, 'plugway/trace_id': traceId } };
      } catch (err) {
        if (err instanceof TimeoutError) {
          await log('timeout', 0, 'timeout');
          return failT(`A tool "${tool}" não respondeu em ${CALL_TIMEOUT_MS / 1000}s.`);
        }
        if (entry.transport === 'builtin') {
          await log('upstream_error', 0, 'UPSTREAM_ERROR');
          return failT('Falha na execução REST (UPSTREAM_ERROR).');
        }
        // RN-OC-003: agente, painel e CallLog recebem só código e mensagem fixa; o detalhe vai redigido para o log técnico.
        const pub = publicUpstreamError(err);
        logUpstreamError(`call ${entry.slug}/${tool}`, err, [], traceId);
        if (pub.code === 'NEEDS_AUTH' || pub.code === 'OAUTH_ISSUER_MISMATCH') {
          await prisma.installation.update({ where: { id: entry.id }, data: { status: 'needs_auth', lastError: publicUpstreamErrorText(err) } }).catch(() => undefined);
          await log('upstream_error', 0, pub.code);
          return failT(`MCP "${mcp}" precisa de nova autorização (${pub.code}). Conecte em ${env.appUrl}/installations/${entry.id}`);
        }
        await log(pub.code === 'UPSTREAM_TIMEOUT' ? 'timeout' : 'upstream_error', 0, pub.code);
        // Falha de conexão: atualiza o status para o painel refletir.
        void refreshToolCache(entry.id).catch(() => undefined);
        return failT(`Erro ao chamar "${mcp}/${tool}" (${pub.code}): ${pub.message}`);
      }
    },
  );

  server.registerTool('search_skills', {
    description: 'Descobrir skills liberadas por nome, alias ou intenção. Retorna metadados para read_skill.',
    inputSchema: {
      query: z.string().trim().max(500).default('').describe('Nome exato ou intenção. Para busca por intenção, inclua termos em inglês quando os pacotes tiverem descrições em inglês.'),
      limit: z.number().int().min(1).max(20).default(3),
    },
    annotations: { readOnlyHint: true },
  }, withHubLog(ctx, 'search_skills', async ({ query, limit }) => {
    const skills = (await publishedSkills(ctx.userId, ctx)).filter(s => !s.plugin);
    const exact = (s: typeof skills[number]) => [s.slug, s.name, ...s.aliases, ...(s.sourcePath ? [s.sourcePath] : [])].some((v) => norm(v) === norm(query));
    const matching = skills.filter((s) => exact(s) || !s.explicitOnly);
    const exactMatches = matching.filter(exact);
    let results = exactMatches.length ? exactMatches : matching;
    if (query && !exactMatches.length) {
      const pool = matching.map((s): ScopeEntry => ({
        id: s.id, name: s.packageName, slug: s.slug, transport: 'skill', status: 'ok',
        description: '', allowedTools: null, allowedEndpoints: null,
        tools: [{ name: s.name, description: s.description, inputSchema: { type: 'object' } }],
      }));
      const byId = new Map(matching.map((s) => [s.id, s]));
      results = (await rankTools(pool, query, limit)).map(({ e }) => byId.get(e.id)!);
    }
    // available: quantas skills esta credencial pode usar, para o agente não supor que só existem as retornadas.
    return json({ available: matching.length, results: results.slice(0, limit).map((s) => ({
      skillId: s.id, revisionId: s.revisionId, packageName: s.packageName, key: s.slug, name: s.name, description: s.description,
      ...(s.sourcePath && { sourcePath: s.sourcePath }),
    })) });
  }));

  const selection = { skillId: z.string().uuid(), revisionId: z.string().uuid() };
  server.registerTool('import_plugin', {
    description: 'Encontra plugins nativos liberados e prepara a importação local do ZIP inteiro no Codex ou Claude Code. Use query para descobrir; envie pluginId, revisionId e client para receber o ZIP e os passos de instalação local. O link vale cinco minutos para iniciar o download.',
    inputSchema: {
      query: z.string().trim().max(500).optional(),
      pluginId: z.string().uuid().optional(),
      revisionId: z.string().uuid().optional(),
      client: z.enum(['codex', 'claude-code']).optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, withHubLog(ctx, 'import_plugin', async ({ query, pluginId, revisionId, client }) => {
    if (!pluginId && !revisionId) {
      const term = norm(query ?? '');
      const plugins = (await publishedSkills(ctx.userId, ctx)).filter(p => p.plugin?.length &&
        (!client || p.plugin.some(target => target.client === client)) &&
        (!term || [p.name, p.packageName, p.description, p.sourcePath ?? '', ...p.aliases].some(value => norm(value).includes(term))));
      return json({ available: plugins.length, results: plugins.slice(0, 20).map(p => ({
        pluginId: p.id, revisionId: p.revisionId, name: p.name, description: p.description, packageName: p.packageName,
        sourcePath: p.sourcePath, targets: p.plugin,
      })) });
    }
    if (!pluginId || !revisionId || !client || query !== undefined) return fail('Para preparar a importação, informe pluginId, revisionId e client. Use query separadamente para descobrir.');
    const access = await authorizedSkillArtifact(ctx, pluginId, revisionId, { client });
    const target = access?.skill.plugin?.find(item => item.client === client);
    if (!access || access.missing.length || !target) return fail('Plugin, revisão ou cliente indisponível para esta credencial.', 'denied');
    const { artifact, packageId } = access;
    const link = await distributionLink(redis, ctx, { skillId: pluginId, revisionId }, artifact, undefined, 'plugin.zip');
    if (!link) return fail('Serviço de download indisponível.');
    const marketplace = `plugway-${pluginId.slice(0, 8)}-${revisionId.slice(0, 8)}`;
    const installation = client === 'codex' ? {
      instructions: 'Em uma pasta dedicada, copie a raiz integral do plugin para plugin/ e grave marketplaceFile dentro dessa pasta dedicada. Nas duas chamadas, substitua <marketplace-dir> pela pasta dedicada. Use os argumentos separados no terminal do cliente. Depois, recarregue a sessão do Codex.',
      marketplaceFile: { path: '.agents/plugins/marketplace.json', json: { name: marketplace, plugins: [{
        name: target.name, source: { source: 'local', path: './plugin' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity',
      }] } },
      commands: [['codex', 'plugin', 'marketplace', 'add', '<marketplace-dir>'], ['codex', 'plugin', 'add', `${target.name}@${marketplace}`]],
    } : {
      instructions: 'Abra uma sessão do Claude Code na raiz do projeto, com <plugin-dir> apontando para a pasta extraída que contém o manifesto indicado. Esta sessão carrega o plugin completo.',
      commands: [['claude', '--plugin-dir', '<plugin-dir>']],
    };
    return json({ pluginId, revisionId, ...target, ...link, format: 'zip', sha256: artifact.sha256, size: artifact.size,
      preparation: archivePreparation, installation,
      windowsPreparation: windowsPreparation(link.url, artifact.sha256, packageId, revisionId, client + '-win32-x64'),
    });
  }));

  server.registerTool('read_skill', {
    description: 'Ler instruções da revisão, uma referência de texto, a lista paginada de arquivos (listFiles: true) ou um bloco de qualquer arquivo (file). Use nextOffset até null. Para reconstruir bytes, decodifique cada bloco conforme encoding. Mesmo com encoding utf8, um bloco binário ou que corta um caractere retorna em base64. Junte os bytes dos blocos antes de decodificar o arquivo.',
    inputSchema: {
      ...selection, ...skillVariant, file: filePath, listFiles: z.boolean().optional(),
      offset: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional().describe('Índice do primeiro arquivo em listFiles ou posição em bytes em file.'),
      limit: z.number().int().min(1).max(MAX_FILE_CHUNK).optional().describe('Quantidade de entradas em listFiles (máximo 100) ou bytes em file (máximo 32768).'),
      encoding: z.enum(['base64', 'utf8']).optional().describe('Base64 força o formato em todos os blocos. UTF-8 e o modo automático devolvem texto quando o bloco contém texto UTF-8 íntegro, e base64 nos demais casos.'),
      reference: z.string().min(1).max(1024).optional().describe('Caminho em references, ou nome único de uma referência.'),
    },
    outputSchema: {
      ...selection, ok: z.boolean(), kind: z.enum(['skill', 'reference', 'files', 'file', 'error']),
      reference: z.string().optional(), content: z.string().optional(), byteLength: z.number().int().nonnegative().optional(),
      name: z.string().optional(), packageName: z.string().optional(), body: z.string().optional(), sourcePath: z.string().optional(),
      references: z.array(z.string()).optional(),
      dependencies: z.array(z.object({ key: z.string(), skillId: z.string().uuid().nullable(), revisionId: z.string().uuid(),
        reason: z.literal('not_granted').optional().describe('A dependência não está liberada para esta credencial; peça ao dono para incluí-la.') })).optional(),
      variants: z.array(z.object({ client: z.string(), platform: z.string(), filename: z.string(),
        sha256: z.string(), requiresInstaller: z.boolean() })).optional(),
      files: z.union([z.string(), z.array(z.object({ path: z.string(), size: z.number(), sha256: z.string() }))]).optional(),
      path: z.string().optional(), sha256: z.string().optional(), artifactSha256: z.string().optional(),
      offset: z.number().optional(), total: z.number().optional(), nextOffset: z.number().nullable().optional(),
      encoding: z.enum(['utf8', 'base64']).optional(), error: z.string().optional(),
      code: z.enum(['denied', 'tool_error', 'upstream_error']).optional(),
    },
    annotations: { readOnlyHint: true },
  }, withHubLog(ctx, 'read_skill', async ({ skillId, revisionId, reference, file, listFiles, offset, limit, encoding, ...variant }) => {
    if (file !== undefined || listFiles) {
      const access = await resolveDistribution(ctx, skillId, revisionId, variant);
      if (access.error) return access.error;
      if (reference !== undefined || (listFiles && file !== undefined)) return fail('Escolha apenas um modo: reference, listFiles ou file.');
      const { artifact } = access.found;
      const context = { skillId, revisionId, artifactSha256: artifact.sha256 };
      if (file === undefined) {
        if (encoding || (limit !== undefined && limit > 100)) return fail('listFiles aceita até 100 entradas por página e não usa encoding.');
        return skillRead('files', { ...context, ...await listSkillFiles(artifact, { offset, limit }) });
      }
      const entry = await getSkillFile(artifact, file);
      const start = offset ?? 0;
      if (start > entry.size) return fail('O offset ultrapassa o tamanho do arquivo.');
      const chunk = entry.bytes.subarray(start, start + (limit ?? 8192));
      const readable = encoding !== 'base64' && isUtf8(chunk) && !containsBinaryControls(chunk);
      const outputEncoding = readable ? 'utf8' : 'base64';
      const end = start + chunk.length;
      return skillRead('file', { ...context, path: entry.path, total: entry.size, sha256: entry.sha256,
        offset: start, byteLength: chunk.length, nextOffset: end < entry.size ? end : null,
        encoding: outputEncoding, content: chunk.toString(outputEncoding) });
    }
    const found = await authorizedSkill(ctx, skillId, revisionId);
    if (!found) return fail('Skill ou revisão indisponível para esta credencial.', 'denied');
    if (offset !== undefined || limit !== undefined || encoding || Object.keys(variant).length) return fail('Para paginar ou selecionar uma variante, use listFiles ou file.');
    const { skill, artifacts } = found;
    if (reference !== undefined) {
      let path = reference;
      if (!Object.hasOwn(skill.references, path)) {
        const matches = reference.includes('/') ? [] : Object.keys(skill.references).filter(key => key.endsWith('/' + reference));
        if (!matches.length) return fail('Referência não encontrada nesta revisão. Use read_skill sem reference para consultar os caminhos em references. Para outros arquivos use listFiles e depois file em read_skill, ou prepare_skill_download na mesma revisão.');
        if (matches.length > 1) {
          const candidates = matches.slice(0, 10).join(', ');
          return fail('Há mais de um arquivo com esse nome. Informe o caminho completo em reference. Caminhos possíveis: ' + candidates +
            (matches.length > 10 ? '. Consulte references em read_skill para ver os demais.' : '.'));
        }
        path = matches[0];
      }
      const content = skill.references[path];
      return skillRead('reference', { skillId, revisionId, reference: path, content, byteLength: Buffer.byteLength(content, 'utf8') });
    }
    return skillRead('skill', {
      skillId, revisionId, name: skill.name, packageName: found.packageName, body: skill.body,
      ...(skill.sourcePath && { sourcePath: skill.sourcePath }),
      references: Object.keys(skill.references),
      dependencies: skill.dependencies.map((key) => {
        const skillId = found.allowed.find((s) => s.key === key)?.id ?? null;
        return { key, skillId, revisionId, ...(skillId ? {} : { reason: 'not_granted' as const }) };
      }),
      variants: publicVariants(artifacts, skill.key),
      files: 'Para instalar ou atualizar no projeto, use prepare_skill_download sem file e extraia o ZIP completo. Ele inclui SKILL.md, scripts, referências e demais arquivos da distribuição, com seus caminhos relativos. Para inspeção, use read_skill com listFiles: true ou file. Use o sha256 do ZIP em variants quando houver mais de uma distribuição.',
    });
  }));

  server.registerTool('prepare_skill_download', {
    description: 'Obter um link privado para o ZIP completo ou somente o arquivo indicado em file. Cinco minutos para iniciar o download.',
    inputSchema: { ...selection, ...skillVariant, file: filePath },
    // A emissão do link lê a distribuição autorizada. A execução local passa pelo terminal do cliente.
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, withHubLog(ctx, 'prepare_skill_download', async ({ skillId, revisionId, file, ...variant }) => {
    const access = await resolveDistribution(ctx, skillId, revisionId, variant);
    if (access.error) return access.error;
    const { artifact, packageId } = access.found;
    const entry = file === undefined ? undefined : await getSkillFileMetadata(artifact, file);
    const link = await distributionLink(redis, ctx, { skillId, revisionId }, artifact, entry?.path);
    if (!link) return fail('Serviço de download indisponível.');
    const { url, expiresAt } = link;
    const digest = artifact.sha256;
    if (entry) return json({ skillId, revisionId, url, expiresAt, path: entry.path, filename: entry.path.split('/').pop(),
      size: entry.size, sha256: entry.sha256, artifactSha256: digest });
    return json({
      windowsPreparation: windowsPreparation(url, digest, packageId, revisionId,
        (variant.client ?? artifact.client) + '-' + (artifact.platform === 'any' ? 'win32-x64' : artifact.platform)),
      url, expiresAt, size: artifact.size,
      format: 'zip', filename: artifact.filename, sha256: digest, requiresInstaller: artifact.requiresInstaller,
      preparation: archivePreparation,
      instructions: artifact.instructions,
    });
  }));

  return server;
}

class TimeoutError extends Error {}
