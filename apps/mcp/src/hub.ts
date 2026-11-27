import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  CALL_TIMEOUT_MS,
  NeedsAuthError,
  callUpstreamTool,
  env,
  loadInstallation,
  prisma,
  refreshToolCache,
  type CachedTool,
  type CallStatus,
} from '@plugway/core';

export const INSTRUCTIONS = `Plugway é um hub de MCPs. Em vez de expor centenas de tools, ele expõe duas:
1. list_mcp_tools: descubra o que está disponível. Sem argumentos, lista os MCPs liberados para esta credencial com o nome e um resumo de cada tool. Com "mcp", devolve o schema completo das tools daquele MCP (filtre com "tool" ou "query").
2. call_mcp_tool: executa uma tool de um MCP: { mcp, tool, arguments }.
Fluxo recomendado: list_mcp_tools() -> list_mcp_tools({ mcp }) para ler o inputSchema -> call_mcp_tool.`;

interface ScopeEntry {
  id: string;
  slug: string;
  name: string;
  status: string;
  description: string;
  tools: CachedTool[];
}

async function scope(grantId: string): Promise<ScopeEntry[]> {
  const rows = await prisma.accessGrantInstallation.findMany({
    where: { grantId },
    include: { installation: { include: { toolCache: true, template: { select: { description: true } } } } },
  });
  return rows
    .map(({ installation: i }) => ({
      id: i.id,
      slug: i.slug,
      name: i.name,
      status: i.status,
      description: i.template?.description ?? '',
      tools: (i.toolCache?.tools as CachedTool[] | undefined) ?? [],
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

function summary(text: string | undefined, max = 160) {
  if (!text) return '';
  const first = text.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function fail(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

function matches(t: CachedTool, q: string) {
  const s = q.toLowerCase();
  return t.name.toLowerCase().includes(s) || (t.description ?? '').toLowerCase().includes(s);
}

export function buildHubServer(ctx: { grantId: string; userId: string }) {
  const server = new McpServer({ name: 'plugway', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'list_mcp_tools',
    {
      title: 'Listar tools dos MCPs',
      description:
        'Lista os MCPs liberados para esta credencial e suas tools. Sem argumentos: visão geral (nome + resumo de cada tool). ' +
        'Com "mcp": schema completo das tools daquele MCP. "tool" filtra uma tool exata; "query" busca por nome/descrição.',
      inputSchema: {
        mcp: z.string().optional().describe('Slug do MCP (ex.: "github"). Omitir para a visão geral.'),
        tool: z.string().optional().describe('Nome exato de uma tool dentro do MCP.'),
        query: z.string().optional().describe('Texto para filtrar tools por nome ou descrição.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ mcp, tool, query }) => {
      const entries = await scope(ctx.grantId);
      if (!entries.length) return fail('Nenhum MCP liberado para esta credencial. Edite o escopo em Credenciais no Plugway.');

      if (!mcp) {
        return json({
          mcps: entries.map((e) => ({
            mcp: e.slug,
            name: e.name,
            status: e.status,
            ...(e.description ? { description: summary(e.description, 240) } : {}),
            tools: e.tools.filter((t) => !query || matches(t, query)).map((t) => ({ name: t.name, summary: summary(t.description) })),
          })),
          next: 'Chame list_mcp_tools({ mcp }) para ver o inputSchema antes de call_mcp_tool.',
        });
      }

      const entry = entries.find((e) => e.slug === mcp);
      if (!entry) return fail(`MCP "${mcp}" não está liberado. Disponíveis: ${entries.map((e) => e.slug).join(', ')}`);
      let tools = entry.tools;
      if (tool) tools = tools.filter((t) => t.name === tool);
      else if (query) tools = tools.filter((t) => matches(t, query));
      if (tool && !tools.length) return fail(`Tool "${tool}" não existe em "${mcp}". Use list_mcp_tools({ mcp: "${mcp}" }).`);
      return json({ mcp: entry.slug, name: entry.name, status: entry.status, tools });
    },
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
    },
    async ({ mcp, tool, arguments: args = {} }) => {
      const started = Date.now();
      const requestBytes = Buffer.byteLength(JSON.stringify(args));
      const entries = await scope(ctx.grantId);
      const entry = entries.find((e) => e.slug === mcp);

      const log = (status: CallStatus, responseBytes: number, error?: string) =>
        prisma.callLog
          .create({
            data: {
              grantId: ctx.grantId,
              installationId: entry?.id ?? null,
              userId: ctx.userId,
              mcp,
              tool,
              status,
              durationMs: Date.now() - started,
              requestBytes,
              responseBytes,
              error: error?.slice(0, 500),
            },
          })
          .catch(() => undefined);

      if (!entry) {
        await log('denied', 0, 'fora do escopo');
        return fail(`MCP "${mcp}" não está liberado para esta credencial.`);
      }
      if (entry.status === 'disabled') {
        await log('denied', 0, 'desativado');
        return fail(`MCP "${mcp}" está desativado no Plugway.`);
      }
      if (entry.status === 'needs_auth') {
        await log('upstream_error', 0, 'needs_auth');
        return fail(`MCP "${mcp}" precisa de autorização. Conecte em ${env.appUrl}/installations/${entry.id}`);
      }

      try {
        const inst = await loadInstallation(entry.id);
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new TimeoutError()), CALL_TIMEOUT_MS);
        });
        const result = await Promise.race([callUpstreamTool(inst, tool, args), timeout]).finally(() => clearTimeout(timer));
        const responseBytes = Buffer.byteLength(JSON.stringify(result));
        await log(result.isError ? 'tool_error' : 'ok', responseBytes);
        return result;
      } catch (err) {
        if (err instanceof TimeoutError) {
          await log('timeout', 0, 'timeout');
          return fail(`A tool "${tool}" não respondeu em ${CALL_TIMEOUT_MS / 1000}s.`);
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (err instanceof NeedsAuthError) {
          await prisma.installation.update({ where: { id: entry.id }, data: { status: 'needs_auth', lastError: msg } }).catch(() => undefined);
          await log('upstream_error', 0, 'needs_auth');
          return fail(`MCP "${mcp}" precisa de nova autorização. Conecte em ${env.appUrl}/installations/${entry.id}`);
        }
        await log('upstream_error', 0, msg);
        // Falha de conexão: atualiza o status para o painel refletir.
        void refreshToolCache(entry.id).catch(() => undefined);
        return fail(`Erro ao chamar "${mcp}/${tool}": ${msg}`);
      }
    },
  );

  return server;
}

class TimeoutError extends Error {}
