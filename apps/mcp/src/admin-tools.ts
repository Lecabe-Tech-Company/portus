import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  NetworkPolicyError,
  Prisma,
  SLUG_RE,
  SpecImportError,
  assertPublicEndpointUrl,
  assertPublicUrl,
  configSchemaSchema,
  connectorLogoSchema,
  countTokens,
  decryptJson,
  discoverApiSpecFromUrl,
  encryptEndpointHeaders,
  encryptJson,
  endpointHooksSchema,
  ensureBuiltinTemplates,
  env,
  httpMethodSchema,
  isBarePackageRef,
  normalizeUrlParams,
  parseApiSpec,
  parsePublicUrl,
  prisma,
  refreshToolCache,
  refreshUserBuiltinInstallations,
  remotePool,
  resolvePackageRef,
  resultText,
  stopStdio,
  toPlugwaySlug,
  urlParamsSchema,
  validateConfigValues,
  validatePackageRef,
  type CallStatus,
  type HttpMethod,
  type InstallationConfig,
  type RestHeaderSecret,
  type RestResponsePolicy,
  type UrlParamMapping,
} from '@plugway/core';

const UID_MIN = 20000;
const UID_MAX = 29899;
const MAX_SCHEMA_BYTES = 64 * 1024;
const SENSITIVE_HEADER_RE =
  /^(authorization|proxy-authorization|cookie|cookie2|x-api-key|api-key|x-auth-token|x-access-token|x-token|x-csrf-token)$/i;
const PLACEHOLDER_RE = /\{[A-Za-z0-9_.\-]+\}/g;

export const ADMIN_INSTRUCTIONS_ADDENDUM = `

[MODO ADMINISTRADOR ATIVO]
Você está conectado como administrador do Plugway e tem acesso às tools plugway_admin_*:
- plugway_admin_list_catalog / plugway_admin_publish_catalog_mcp / plugway_admin_manage_catalog_mcp: listar, publicar (já aprovado) e moderar MCPs no catálogo (stdio npm/PyPI ou remoto HTTP/SSE).
- plugway_admin_list_mcps / plugway_admin_register_mcp / plugway_admin_manage_mcp: listar, cadastrar/instalar (do catálogo ou remoto por URL), atualizar, dar refresh nas tools ou remover conectores.
- plugway_admin_import_api: importar APIs completas a partir de uma URL de documentação/OpenAPI/Swagger/Postman/Scribe (ou documento bruto), com suporte a dryRun=true para preview.
- plugway_admin_manage_api: listar APIs/endpoints, criar APIs e criar/atualizar/remover endpoints REST (incluindo pré/pós-chamadas).`;

export const ADMIN_TOOL_NAMES = [
  'plugway_admin_list_catalog',
  'plugway_admin_publish_catalog_mcp',
  'plugway_admin_manage_catalog_mcp',
  'plugway_admin_list_mcps',
  'plugway_admin_register_mcp',
  'plugway_admin_manage_mcp',
  'plugway_admin_import_api',
  'plugway_admin_manage_api',
] as const;

export interface AdminToolContext {
  grantId: string;
  userId: string;
  role?: 'user' | 'admin';
}

function json(value: unknown, traceId?: string): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    ...(traceId ? { _meta: { 'plugway/trace_id': traceId } } : {}),
  };
}

function fail(text: string, traceId?: string): CallToolResult {
  return {
    content: [{ type: 'text', text: traceId ? `${text} (trace_id: ${traceId})` : text }],
    isError: true,
    ...(traceId ? { _meta: { 'plugway/trace_id': traceId } } : {}),
  };
}

function joinBaseAndPath(baseUrl: string, rawPath: string): string {
  const trimmedPath = rawPath.trim();
  if (/^https?:\/\//i.test(trimmedPath)) return trimmedPath;
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmedPath || trimmedPath === '/') return cleanBase;
  const suffix = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;
  return `${cleanBase}${suffix}`;
}

function assertNoHostPlaceholders(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const schemeIdx = trimmed.indexOf('://');
  if (schemeIdx < 0) throw new Error('Use http:// ou https://');
  const afterScheme = trimmed.slice(schemeIdx + 3);
  const hostEnd = afterScheme.search(/[/?#]/);
  const authority = hostEnd >= 0 ? afterScheme.slice(0, hostEnd) : afterScheme;
  if (authority.includes('{') || authority.includes('}')) {
    throw new Error('Placeholders {param} não são permitidos no domínio/host da URL');
  }
  return trimmed.replace(PLACEHOLDER_RE, 'param');
}

function makeUniqueSlug(base: string, used: Set<string>): string {
  const clean = toPlugwaySlug(base, 'endpoint');
  if (!used.has(clean)) return clean;
  for (let n = 2; n <= 999; n++) {
    const suffix = `-${n}`;
    const candidate = `${clean.slice(0, Math.max(2, 40 - suffix.length))}${suffix}`;
    if (SLUG_RE.test(candidate) && !used.has(candidate)) return candidate;
  }
  return `${clean.slice(0, 32)}-${randomUUID().slice(0, 6)}`;
}

async function allocateUid(): Promise<number> {
  const used = new Set(
    (await prisma.installation.findMany({ where: { sandboxUid: { not: null } }, select: { sandboxUid: true } })).map(
      (r) => r.sandboxUid!,
    ),
  );
  for (let uid = UID_MIN; uid <= UID_MAX; uid++) if (!used.has(uid)) return uid;
  throw new Error('Sem uids de sandbox livres');
}

async function disconnectInstallation(inst: { id: string; transport: string }) {
  if (inst.transport === 'builtin') return;
  if (inst.transport === 'stdio') await stopStdio(inst.id);
  else await remotePool.drop(inst.id);
}

/**
 * Revalida no banco que o usuário conectado ainda é admin ativo (defense-in-depth),
 * executa a operação administrativa e registra auditoria em CallLog.
 */
function withAdminAudit<TInput>(
  ctx: AdminToolContext,
  toolName: (typeof ADMIN_TOOL_NAMES)[number],
  fn: (input: TInput, adminUserId: string, traceId: string) => Promise<CallToolResult>,
) {
  return async (input: TInput): Promise<CallToolResult> => {
    const started = Date.now();
    const traceId = randomUUID();
    const inText = JSON.stringify(input ?? {});
    const requestBytes = Buffer.byteLength(inText);
    const inputTokens = countTokens(inText);

    const recordLog = (status: CallStatus, responseBytes: number, error?: string, outputTokens = 0) =>
      prisma.callLog
        .create({
          data: {
            id: traceId,
            grantId: ctx.grantId,
            userId: ctx.userId,
            mcp: 'plugway-admin',
            tool: toolName,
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

    const user = await prisma.user.findUnique({
      where: { id: ctx.userId },
      select: { id: true, role: true, suspendedAt: true },
    });
    if (!user || user.role !== 'admin' || user.suspendedAt) {
      await recordLog('denied', 0, 'admin_only');
      return fail('Acesso negado: esta ferramenta está disponível apenas para administradores ativos do Plugway.', traceId);
    }

    try {
      const result = await fn(input, user.id, traceId);
      const outText = resultText(result);
      await recordLog(
        result.isError ? 'tool_error' : 'ok',
        Buffer.byteLength(outText),
        result.isError ? outText.slice(0, 300) : undefined,
        countTokens(outText),
      );
      return { ...result, _meta: { ...result._meta, 'plugway/trace_id': traceId } };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordLog('tool_error', 0, msg);
      return fail(`Falha em ${toolName}: ${msg}`, traceId);
    }
  };
}

const headerItemSchema = z.object({
  name: z.string().trim().regex(/^[A-Za-z0-9-]{1,100}$/, 'Nome de header inválido'),
  value: z.string().max(8192),
});

const oauthClientInputSchema = z.object({
  clientId: z.string().trim().max(500),
  clientSecret: z.string().max(2000).optional(),
});

const sharedRestHeaderSchema = z.object({
  name: z.string().trim().min(1).max(100),
  value: z.string().max(8192).optional(),
  secret: z.boolean().optional(),
});

/** Registra as ferramentas administrativas do Plugway no McpServer (somente para role === 'admin'). */
export function registerAdminTools(server: McpServer, ctx: AdminToolContext) {
  // 1. Listar catálogo
  server.registerTool(
    'plugway_admin_list_catalog',
    {
      title: '[Admin] Listar catálogo de MCPs',
      description:
        'Lista ou busca conectores no catálogo do Plugway (aprovados, em revisão ou recusados), retornando ID, slug, pacote/URL, configSchema e contagem de instalações.',
      inputSchema: {
        query: z.string().optional().describe('Filtro opcional por nome, slug ou descrição.'),
        status: z.enum(['approved', 'pending', 'rejected', 'all']).optional().describe('Status no catálogo (padrão: approved).'),
        limit: z.number().int().min(1).max(100).optional().describe('Máximo de resultados (padrão: 30).'),
      },
      annotations: { readOnlyHint: true },
    },
    withAdminAudit(ctx, 'plugway_admin_list_catalog', async ({ query, status = 'approved', limit = 30 }, _adminId, traceId) => {
      const term = query?.trim();
      const rows = await prisma.template.findMany({
        where: {
          ...(status !== 'all' ? { status } : {}),
          ...(term
            ? {
                OR: [
                  { name: { contains: term, mode: 'insensitive' } },
                  { slug: { contains: term, mode: 'insensitive' } },
                  { description: { contains: term, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          logoUrl: true,
          transport: true,
          runtime: true,
          command: true,
          args: true,
          packageRef: true,
          url: true,
          configSchema: true,
          upstreamAuth: true,
          oauthScopes: true,
          visibility: true,
          status: true,
          reviewNote: true,
          supersedesId: true,
          createdAt: true,
          _count: { select: { installations: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: limit,
      });

      return json(
        {
          total: rows.length,
          templates: rows.map(({ _count, logoUrl, ...t }) => ({
            ...t,
            hasLogo: Boolean(logoUrl),
            installCount: _count.installations,
          })),
        },
        traceId,
      );
    }),
  );

  // 2. Publicar MCP no catálogo
  server.registerTool(
    'plugway_admin_publish_catalog_mcp',
    {
      title: '[Admin] Publicar MCP no catálogo',
      description:
        'Publica um novo MCP (pacote stdio npm/PyPI ou servidor remoto HTTP/SSE) ou uma nova versão (via supersedesId) diretamente no catálogo do Plugway com aprovação automática.',
      inputSchema: {
        name: z.string().trim().min(2).max(80).describe('Nome de exibição do conector (ex.: "Linear").'),
        slug: z.string().trim().toLowerCase().optional().describe('Slug 2–40 chars (a-z, 0-9, hífen). Gerado automaticamente do nome se omitido.'),
        description: z.string().trim().max(2000).optional().describe('Descrição curta do conector.'),
        transport: z.enum(['stdio', 'http', 'sse']).describe('Tipo: "stdio" (pacote npm/PyPI), "http" (Streamable HTTP) ou "sse".'),
        runtime: z.enum(['node', 'python']).optional().describe('Obrigatório quando transport="stdio": "node" (npx) ou "python" (uvx).'),
        packageRef: z
          .string()
          .trim()
          .max(300)
          .optional()
          .describe('Obrigatório quando transport="stdio". Nome do pacote (versão mais recente é fixada automaticamente) ou versão exata (pkg@1.2.3 / pkg==1.2.3).'),
        command: z.string().trim().max(120).optional().describe('Executável dentro do pacote (opcional, útil para Python uvx).'),
        args: z.array(z.string().max(500)).max(30).optional().describe('Argumentos fixos para stdio.'),
        url: z.string().trim().url().max(2000).optional().describe('URL HTTPS pública do MCP (obrigatório quando transport="http" ou "sse").'),
        upstreamAuth: z.enum(['none', 'headers', 'oauth']).optional().describe('Autenticação do MCP remoto: "none", "headers" ou "oauth" (padrão: "none").'),
        oauthScopes: z.string().trim().max(1000).optional().describe('Escopos OAuth padrão separados por espaço.'),
        configSchema: configSchemaSchema.optional().describe('Campos de configuração preenchidos ao instalar (env/header/arg).'),
        visibility: z.enum(['public', 'private']).optional().describe('Visibilidade no catálogo: "public" (padrão) ou "private".'),
        logoUrl: z.string().max(750_000).optional().describe('Logo opcional em data URI base64 (JPG, PNG, SVG, WebP ou AVIF até 512 KB).'),
        supersedesId: z.string().uuid().optional().describe('UUID da versão anterior no catálogo ao publicar uma atualização.'),
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    withAdminAudit(ctx, 'plugway_admin_publish_catalog_mcp', async (input, adminUserId, traceId) => {
      const slug = (input.slug ? input.slug.trim().toLowerCase() : toPlugwaySlug(input.name, 'mcp'));
      if (!SLUG_RE.test(slug)) {
        return fail('Slug inválido. Use 2–40 letras minúsculas, números ou hífen.', traceId);
      }

      if (input.command && !/^[\w.-]*$/.test(input.command)) {
        return fail('Comando inválido.', traceId);
      }
      if (input.oauthScopes && !/^[\w:./ -]*$/.test(input.oauthScopes)) {
        return fail('Escopos OAuth inválidos.', traceId);
      }

      let validatedLogo: string | null = null;
      if (input.logoUrl) {
        const parsedLogo = connectorLogoSchema.safeParse(input.logoUrl);
        if (!parsedLogo.success) {
          return fail(parsedLogo.error.issues[0]?.message ?? 'Logo inválido.', traceId);
        }
        validatedLogo = parsedLogo.data;
      }

      let resolvedPackageRef: string | null = null;
      let validatedUrl: string | null = null;
      const upstreamAuth = input.upstreamAuth ?? 'none';

      if (input.transport === 'stdio') {
        if (!input.runtime) return fail('Informe "runtime" ("node" ou "python") para transport="stdio".', traceId);
        if (!input.packageRef) return fail('Informe "packageRef" para transport="stdio".', traceId);
        if (upstreamAuth === 'oauth') return fail('OAuth só vale para MCP remoto (http/sse).', traceId);

        if (!isBarePackageRef(input.runtime, input.packageRef)) {
          const preErr = validatePackageRef(input.runtime, input.packageRef);
          if (preErr) return fail(`Pacote inválido: ${preErr}`, traceId);
        }
        resolvedPackageRef = await resolvePackageRef(input.runtime, input.packageRef);
        const postErr = validatePackageRef(input.runtime, resolvedPackageRef);
        if (postErr) return fail(`Pacote inválido: ${postErr}`, traceId);
      } else {
        if (!input.url) return fail('Informe "url" para MCP remoto (http/sse).', traceId);
        await assertPublicUrl(input.url);
        validatedUrl = input.url;
      }

      if (input.supersedesId) {
        const prev = await prisma.template.findUnique({ where: { id: input.supersedesId }, select: { id: true } });
        if (!prev) return fail('Versão anterior (supersedesId) não encontrada.', traceId);
      }

      const created = await prisma.template.create({
        data: {
          name: input.name,
          slug,
          description: input.description ?? '',
          logoUrl: validatedLogo,
          transport: input.transport,
          runtime: input.transport === 'stdio' ? input.runtime! : null,
          command: input.transport === 'stdio' ? (input.command || null) : null,
          args: input.transport === 'stdio' ? (input.args ?? []) : [],
          packageRef: resolvedPackageRef,
          url: validatedUrl,
          configSchema: input.configSchema ?? [],
          upstreamAuth,
          oauthScopes: upstreamAuth === 'oauth' ? (input.oauthScopes || null) : null,
          visibility: input.visibility ?? 'public',
          supersedesId: input.supersedesId ?? null,
          authorId: adminUserId,
          status: 'approved',
          reviewedById: adminUserId,
          reviewedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          slug: true,
          transport: true,
          runtime: true,
          packageRef: true,
          url: true,
          upstreamAuth: true,
          visibility: true,
          status: true,
          createdAt: true,
        },
      });

      return json(
        {
          ok: true,
          template: created,
          catalogUrl: `${env.appUrl}/installations`,
          next: `Use plugway_admin_register_mcp({ source: "template", templateId: "${created.id}" }) para instalar este conector agora.`,
        },
        traceId,
      );
    }),
  );

  // 3. Moderar / gerenciar MCP no catálogo
  server.registerTool(
    'plugway_admin_manage_catalog_mcp',
    {
      title: '[Admin] Gerenciar MCP no catálogo',
      description: 'Aprova, recusa, atualiza o logo ou exclui um conector do catálogo do Plugway.',
      inputSchema: {
        templateId: z.string().uuid().optional().describe('UUID do template no catálogo.'),
        slug: z.string().trim().toLowerCase().optional().describe('Slug do template (alternativa a templateId; pega a versão mais recente).'),
        action: z.enum(['approve', 'reject', 'update_logo', 'delete']).describe('Ação a executar no catálogo.'),
        note: z.string().trim().max(2000).optional().describe('Motivo (obrigatório em action="reject").'),
        logoUrl: z.string().max(750_000).nullable().optional().describe('Data URI base64 (JPG/PNG/SVG/WebP/AVIF) ou null para remover (usado em action="update_logo").'),
      },
      annotations: { readOnlyHint: false },
    },
    withAdminAudit(ctx, 'plugway_admin_manage_catalog_mcp', async ({ templateId, slug, action, note, logoUrl }, adminUserId, traceId) => {
      if (!templateId && !slug) return fail('Informe templateId ou slug.', traceId);
      const t = templateId
        ? await prisma.template.findUnique({ where: { id: templateId } })
        : await prisma.template.findFirst({ where: { slug }, orderBy: { createdAt: 'desc' } });
      if (!t) return fail('Template não encontrado no catálogo.', traceId);

      if (action === 'approve' || action === 'reject') {
        if (t.transport === 'builtin') return fail('Tools oficiais do Plugway não podem ser recusadas/moderadas.', traceId);
        if (action === 'reject' && !note) return fail('Informe "note" explicando o motivo da recusa.', traceId);
        const updated = await prisma.template.update({
          where: { id: t.id },
          data: {
            status: action === 'approve' ? 'approved' : 'rejected',
            reviewNote: note ?? null,
            reviewedById: adminUserId,
            reviewedAt: new Date(),
          },
          select: { id: true, name: true, slug: true, status: true, reviewNote: true },
        });
        return json({ ok: true, template: updated }, traceId);
      }

      if (action === 'update_logo') {
        let nextLogo: string | null = null;
        if (logoUrl !== null && logoUrl !== undefined) {
          const parsed = connectorLogoSchema.safeParse(logoUrl);
          if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Logo inválido.', traceId);
          nextLogo = parsed.data;
        }
        const updated = await prisma.template.update({
          where: { id: t.id },
          data: { logoUrl: nextLogo },
          select: { id: true, name: true, slug: true, logoUrl: true },
        });
        return json({ ok: true, id: updated.id, slug: updated.slug, hasLogo: Boolean(updated.logoUrl) }, traceId);
      }

      // delete
      if (t.transport === 'builtin') return fail('Tools oficiais do Plugway não podem ser excluídas.', traceId);
      const insts = await prisma.installation.findMany({ where: { templateId: t.id }, select: { id: true, transport: true } });
      await Promise.all(insts.map((i) => disconnectInstallation(i)));
      await prisma.$transaction([
        prisma.installation.deleteMany({ where: { templateId: t.id } }),
        prisma.template.delete({ where: { id: t.id } }),
      ]);
      return json({ ok: true, deletedId: t.id, slug: t.slug, removedInstallations: insts.length }, traceId);
    }),
  );

  // 4. Listar conectores instalados do admin
  server.registerTool(
    'plugway_admin_list_mcps',
    {
      title: '[Admin] Listar conectores instalados',
      description: 'Lista todos os conectores (MCPs) instalados na sua conta do Plugway com status, contagem de tools, erros e se estão liberados na credencial atual.',
      inputSchema: {
        query: z.string().optional().describe('Filtro opcional por nome, slug ou URL.'),
        status: z.enum(['all', 'pending', 'ok', 'error', 'needs_auth', 'disabled']).optional().describe('Filtrar por status (padrão: all).'),
      },
      annotations: { readOnlyHint: true },
    },
    withAdminAudit(ctx, 'plugway_admin_list_mcps', async ({ query, status = 'all' }, adminUserId, traceId) => {
      const term = query?.trim().toLowerCase();
      const [rows, grantLinks] = await Promise.all([
        prisma.installation.findMany({
          where: {
            userId: adminUserId,
            ...(status !== 'all' ? { status } : {}),
          },
          include: {
            template: { select: { id: true, slug: true, name: true, packageRef: true } },
            toolCache: { select: { tools: true, refreshedAt: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.accessGrantInstallation.findMany({
          where: { grantId: ctx.grantId },
          select: { installationId: true },
        }),
      ]);
      const attached = new Set(grantLinks.map((g) => g.installationId));
      const filtered = term
        ? rows.filter((r) => `${r.name} ${r.slug} ${r.url ?? ''} ${r.template?.packageRef ?? ''}`.toLowerCase().includes(term))
        : rows;

      return json(
        {
          total: filtered.length,
          installations: filtered.map((r) => ({
            id: r.id,
            slug: r.slug,
            name: r.name,
            transport: r.transport,
            url: r.url,
            upstreamAuth: r.upstreamAuth,
            status: r.status,
            lastError: r.lastError,
            hasLogo: Boolean(r.logoUrl),
            templateSlug: r.template?.slug ?? null,
            packageRef: r.template?.packageRef ?? null,
            toolCount: Array.isArray(r.toolCache?.tools) ? r.toolCache!.tools.length : 0,
            attachedToCurrentGrant: attached.has(r.id),
            panelUrl: `${env.appUrl}/installations/${r.id}`,
          })),
        },
        traceId,
      );
    }),
  );

  // 5. Cadastrar / instalar um novo MCP
  server.registerTool(
    'plugway_admin_register_mcp',
    {
      title: '[Admin] Cadastrar novo conector MCP',
      description:
        'Instala um conector do catálogo (source="template" via templateId ou templateSlug) OU cadastra um servidor MCP remoto personalizado por URL (source="remote"). ' +
        'Pode já vincular à credencial atual (attachToCurrentGrant=true por padrão) e descobrir as tools imediatamente.',
      inputSchema: {
        source: z.enum(['template', 'remote']).describe('"template" para instalar do catálogo, "remote" para MCP remoto por URL (HTTP/SSE).'),
        templateId: z.string().uuid().optional().describe('UUID do template do catálogo (quando source="template").'),
        templateSlug: z.string().trim().toLowerCase().optional().describe('Slug do template aprovado no catálogo (alternativa a templateId).'),
        url: z.string().trim().url().max(2000).optional().describe('URL pública do servidor MCP remoto (quando source="remote").'),
        transport: z.enum(['http', 'sse']).optional().describe('Transporte do MCP remoto (padrão: "http").'),
        name: z.string().trim().min(1).max(80).optional().describe('Nome do conector (obrigatório em source="remote"; opcional em source="template").'),
        slug: z.string().trim().toLowerCase().optional().describe('Slug 2–40 chars (gerado automaticamente se omitido).'),
        logoUrl: z.string().max(750_000).optional().describe('Logo opcional em data URI base64 (JPG, PNG, SVG, WebP ou AVIF até 512 KB).'),
        values: z.record(z.string().max(8192)).optional().describe('Valores de configuração exigidos pelo configSchema do template.'),
        upstreamAuth: z.enum(['none', 'headers', 'oauth']).optional().describe('Autenticação para source="remote" (padrão: "none").'),
        headers: z.array(headerItemSchema).max(20).optional().describe('Headers fixos quando source="remote" e upstreamAuth="headers".'),
        oauthClient: oauthClientInputSchema.optional().describe('Client OAuth próprio opcional (quando upstreamAuth="oauth").'),
        oauthScopes: z.string().trim().max(1000).optional().describe('Escopos OAuth opcionais.'),
        endpointIds: z.array(z.string().uuid()).max(500).optional().describe('IDs de endpoints REST para restringir o conector nativo plugway-rest.'),
        attachToCurrentGrant: z.boolean().optional().describe('Se true (padrão), já libera o conector na credencial MCP atualmente conectada.'),
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    withAdminAudit(ctx, 'plugway_admin_register_mcp', async (input, adminUserId, traceId) => {
      if (input.oauthScopes && !/^[\w:./ -]*$/.test(input.oauthScopes)) {
        return fail('Escopos OAuth inválidos.', traceId);
      }

      let validatedLogo: string | null = null;
      if (input.logoUrl) {
        const parsed = connectorLogoSchema.safeParse(input.logoUrl);
        if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Logo inválido.', traceId);
        validatedLogo = parsed.data;
      }

      let data: Prisma.InstallationUncheckedCreateInput;
      let resolvedName: string;
      let resolvedSlug: string;

      if (input.source === 'template') {
        if (input.templateSlug === 'plugway-rest') {
          await ensureBuiltinTemplates();
        }
        const t = input.templateId
          ? await prisma.template.findFirst({
              where: { id: input.templateId, status: 'approved', OR: [{ visibility: 'public' }, { authorId: adminUserId }] },
            })
          : input.templateSlug
            ? await prisma.template.findFirst({
                where: {
                  slug: input.templateSlug,
                  status: 'approved',
                  OR: [{ visibility: 'public' }, { authorId: adminUserId }],
                  supersededBy: { none: { status: 'approved' } },
                },
                orderBy: { createdAt: 'desc' },
              })
            : null;
        if (!t) return fail('Template não encontrado ou não aprovado no catálogo.', traceId);

        resolvedName = input.name?.trim() || t.name;
        resolvedSlug = input.slug?.trim().toLowerCase() || t.slug;
        if (!SLUG_RE.test(resolvedSlug)) return fail('Slug inválido. Use 2–40 letras minúsculas, números ou hífen.', traceId);

        const existing = await prisma.installation.findUnique({ where: { userId_slug: { userId: adminUserId, slug: resolvedSlug } } });
        if (existing) return fail(`Já existe um conector instalado com o slug "${resolvedSlug}". Informe outro "slug".`, traceId);

        const values = input.values ?? {};
        const valErrors = validateConfigValues(t.configSchema, values);
        if (Object.keys(valErrors).length) {
          return fail(`Campos obrigatórios ausentes/inválidos: ${Object.entries(valErrors).map(([k, v]) => `${k} (${v})`).join(', ')}`, traceId);
        }

        let endpointIds: string[] | undefined;
        if (t.transport === 'builtin' && input.endpointIds?.length) {
          const unique = [...new Set(input.endpointIds)];
          const count = await prisma.restEndpoint.count({ where: { userId: adminUserId, id: { in: unique } } });
          if (count !== unique.length) return fail('Um ou mais endpointIds informados não existem na sua conta.', traceId);
          endpointIds = unique;
        }

        data = {
          userId: adminUserId,
          templateId: t.id,
          slug: resolvedSlug,
          name: resolvedName,
          logoUrl: validatedLogo,
          transport: t.transport,
          url: t.url,
          upstreamAuth: t.upstreamAuth,
          config: encryptJson({
            values,
            oauthClient: input.oauthClient?.clientId ? input.oauthClient : undefined,
            oauthScopes: input.oauthScopes || undefined,
            ...(endpointIds?.length ? { endpointIds } : {}),
          } satisfies InstallationConfig),
          sandboxUid: t.transport === 'stdio' ? await allocateUid() : null,
        };
      } else {
        if (!input.url) return fail('Informe "url" quando source="remote".', traceId);
        if (!input.name?.trim()) return fail('Informe "name" quando source="remote".', traceId);
        await assertPublicUrl(input.url);

        resolvedName = input.name.trim();
        resolvedSlug = input.slug?.trim().toLowerCase() || toPlugwaySlug(resolvedName, 'mcp');
        if (!SLUG_RE.test(resolvedSlug)) return fail('Slug inválido. Use 2–40 letras minúsculas, números ou hífen.', traceId);

        const existing = await prisma.installation.findUnique({ where: { userId_slug: { userId: adminUserId, slug: resolvedSlug } } });
        if (existing) return fail(`Já existe um conector instalado com o slug "${resolvedSlug}". Informe outro "slug".`, traceId);

        const upstreamAuth = input.upstreamAuth ?? 'none';
        data = {
          userId: adminUserId,
          slug: resolvedSlug,
          name: resolvedName,
          logoUrl: validatedLogo,
          transport: input.transport ?? 'http',
          url: input.url,
          upstreamAuth,
          config: encryptJson({
            values: {},
            headers: (input.headers ?? []).filter((h) => h.name),
            oauthClient: input.oauthClient?.clientId ? input.oauthClient : undefined,
            oauthScopes: input.oauthScopes || undefined,
          } satisfies InstallationConfig),
        };
      }

      const inst = await prisma.installation.create({ data });

      const shouldAttach = input.attachToCurrentGrant !== false;
      if (shouldAttach) {
        await prisma.accessGrantInstallation
          .upsert({
            where: { grantId_installationId: { grantId: ctx.grantId, installationId: inst.id } },
            create: { grantId: ctx.grantId, installationId: inst.id },
            update: {},
          })
          .catch(() => undefined);
      }

      if (inst.transport === 'stdio') {
        // stdio (npx/uvx) pode levar dezenas de segundos no primeiro download; atualiza em background.
        void refreshToolCache(inst.id).catch(() => undefined);
      } else {
        await refreshToolCache(inst.id).catch(() => undefined);
      }

      const refreshed = await prisma.installation.findUnique({
        where: { id: inst.id },
        include: { toolCache: { select: { tools: true } } },
      });
      const toolCount = Array.isArray(refreshed?.toolCache?.tools) ? refreshed!.toolCache!.tools.length : 0;

      return json(
        {
          ok: true,
          installation: {
            id: inst.id,
            slug: inst.slug,
            name: inst.name,
            transport: inst.transport,
            status: refreshed?.status ?? inst.status,
            lastError: refreshed?.lastError ?? null,
            toolCount,
            attachedToCurrentGrant: shouldAttach,
            panelUrl: `${env.appUrl}/installations/${inst.id}`,
          },
          ...(refreshed?.status === 'needs_auth'
            ? { actionRequired: `Conector usa OAuth. Conclua a autorização no navegador em ${env.appUrl}/installations/${inst.id}` }
            : {}),
        },
        traceId,
      );
    }),
  );

  // 6. Gerenciar conector instalado
  server.registerTool(
    'plugway_admin_manage_mcp',
    {
      title: '[Admin] Gerenciar conector instalado',
      description: 'Atualiza configuração/logo, força descoberta de tools (refresh), ativa/desativa, vincula/desvincula da credencial atual ou remove um conector instalado.',
      inputSchema: {
        installationId: z.string().uuid().optional().describe('UUID da instalação.'),
        slug: z.string().trim().toLowerCase().optional().describe('Slug da instalação (alternativa a installationId).'),
        action: z.enum(['refresh', 'enable', 'disable', 'update', 'delete', 'attach_grant', 'detach_grant']),
        name: z.string().trim().min(1).max(80).optional(),
        newSlug: z.string().trim().toLowerCase().optional(),
        url: z.string().trim().url().max(2000).optional(),
        logoUrl: z.string().max(750_000).nullable().optional(),
        values: z.record(z.string().max(8192)).optional(),
        headers: z.array(headerItemSchema).max(20).optional(),
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    withAdminAudit(ctx, 'plugway_admin_manage_mcp', async (input, adminUserId, traceId) => {
      if (!input.installationId && !input.slug) return fail('Informe installationId ou slug.', traceId);
      const inst = input.installationId
        ? await prisma.installation.findFirst({ where: { id: input.installationId, userId: adminUserId }, include: { template: true } })
        : await prisma.installation.findFirst({ where: { slug: input.slug, userId: adminUserId }, include: { template: true } });
      if (!inst) return fail('Conector instalado não encontrado.', traceId);

      if (input.action === 'attach_grant') {
        await prisma.accessGrantInstallation.upsert({
          where: { grantId_installationId: { grantId: ctx.grantId, installationId: inst.id } },
          create: { grantId: ctx.grantId, installationId: inst.id },
          update: {},
        });
        return json({ ok: true, id: inst.id, slug: inst.slug, attachedToCurrentGrant: true }, traceId);
      }

      if (input.action === 'detach_grant') {
        await prisma.accessGrantInstallation.deleteMany({ where: { grantId: ctx.grantId, installationId: inst.id } });
        return json({ ok: true, id: inst.id, slug: inst.slug, attachedToCurrentGrant: false }, traceId);
      }

      if (input.action === 'delete') {
        await disconnectInstallation(inst);
        await prisma.installation.delete({ where: { id: inst.id } });
        return json({ ok: true, deletedId: inst.id, slug: inst.slug }, traceId);
      }

      if (input.action === 'disable') {
        await prisma.installation.update({ where: { id: inst.id }, data: { status: 'disabled' } });
        await disconnectInstallation(inst);
        return json({ ok: true, id: inst.id, slug: inst.slug, status: 'disabled' }, traceId);
      }

      if (input.action === 'enable' || input.action === 'refresh') {
        if (input.action === 'enable') {
          await prisma.installation.update({ where: { id: inst.id }, data: { status: 'pending' } });
        }
        await disconnectInstallation(inst);
        await refreshToolCache(inst.id);
        const updated = await prisma.installation.findUnique({
          where: { id: inst.id },
          include: { toolCache: { select: { tools: true } } },
        });
        return json(
          {
            ok: true,
            id: inst.id,
            slug: inst.slug,
            status: updated?.status,
            lastError: updated?.lastError ?? null,
            toolCount: Array.isArray(updated?.toolCache?.tools) ? updated!.toolCache!.tools.length : 0,
          },
          traceId,
        );
      }

      // action === 'update'
      const updateData: Prisma.InstallationUpdateInput = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.newSlug !== undefined && input.newSlug !== inst.slug) {
        if (!SLUG_RE.test(input.newSlug)) return fail('newSlug inválido.', traceId);
        const clash = await prisma.installation.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.newSlug } } });
        if (clash) return fail(`Slug "${input.newSlug}" já está em uso.`, traceId);
        updateData.slug = input.newSlug;
      }
      if (input.logoUrl !== undefined) {
        if (input.logoUrl === null) {
          updateData.logoUrl = null;
        } else {
          const parsed = connectorLogoSchema.safeParse(input.logoUrl);
          if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Logo inválido.', traceId);
          updateData.logoUrl = parsed.data;
        }
      }
      let reconnect = false;
      if (input.url !== undefined && !inst.templateId) {
        await assertPublicUrl(input.url);
        updateData.url = input.url;
        reconnect = true;
      }
      if (input.values || input.headers) {
        const current = decryptJson<InstallationConfig>(inst.config, { values: {} });
        const values = { ...current.values };
        for (const [k, v] of Object.entries(input.values ?? {})) if (v !== '') values[k] = v;
        if (inst.template) {
          const errs = validateConfigValues(inst.template.configSchema, values);
          if (Object.keys(errs).length) return fail(`Configuração inválida: ${Object.values(errs).join(', ')}`, traceId);
        }
        const headers = input.headers
          ? input.headers.filter((h) => h.name).map((h) => ({ name: h.name, value: h.value || current.headers?.find((c) => c.name === h.name)?.value || '' }))
          : current.headers;
        updateData.config = encryptJson({ ...current, values, headers } satisfies InstallationConfig);
        reconnect = true;
      }

      const saved = await prisma.installation.update({ where: { id: inst.id }, data: updateData });
      if (reconnect) {
        await disconnectInstallation(inst);
        if (inst.transport === 'stdio') void refreshToolCache(inst.id).catch(() => undefined);
        else await refreshToolCache(inst.id).catch(() => undefined);
      }
      return json({ ok: true, id: saved.id, slug: saved.slug, name: saved.name, reconnected: reconnect }, traceId);
    }),
  );

  // 7. Importar API por URL ou especificação OpenAPI/Swagger/Postman/Scribe/Docs
  server.registerTool(
    'plugway_admin_import_api',
    {
      title: '[Admin] Importar API por URL ou especificação',
      description:
        'Descobre e importa endpoints REST automaticamente a partir de uma URL (OpenAPI, Swagger, Postman, Scribe, Redoc, Scalar, ReadMe ou docs) ou documento JSON/YAML bruto. ' +
        'Use dryRun=true para inspecionar operações, servidores e esquemas de autenticação antes de importar; com dryRun=false (padrão) cria/reutiliza a API e importa os endpoints de forma resiliente.',
      inputSchema: {
        url: z.string().trim().url().max(2000).optional().describe('URL da especificação OpenAPI/Swagger/Postman ou página de documentação da API.'),
        document: z.string().optional().describe('Alternativa à URL: conteúdo bruto JSON ou YAML da especificação.'),
        fetchHeaders: z.record(z.string().max(4096)).optional().describe('Headers opcionais usados somente ao baixar a URL da documentação.'),
        dryRun: z.boolean().optional().describe('Se true, apenas analisa e retorna o preview sem gravar no banco (padrão: false).'),
        serviceId: z.string().uuid().optional().describe('UUID de uma API existente para anexar os endpoints (opcional).'),
        serviceName: z.string().trim().min(1).max(80).optional().describe('Nome personalizado para a API (sobrescreve a sugestão).'),
        serviceSlug: z.string().trim().toLowerCase().optional().describe('Slug personalizado da API (reutiliza API existente se já houver com esse slug).'),
        serviceDescription: z.string().trim().max(2000).optional().describe('Descrição personalizada da API.'),
        baseUrl: z.string().trim().url().max(2000).optional().describe('URL base da API (sobrescreve o server detectado na spec).'),
        includeSlugs: z.array(z.string()).max(1000).optional().describe('Opcional: importar apenas operações com esses slugs.'),
        includeMethods: z.array(httpMethodSchema).optional().describe('Opcional: importar apenas operações desses métodos HTTP.'),
        includeTags: z.array(z.string()).optional().describe('Opcional: importar apenas operações com alguma dessas tags.'),
        sharedHeaders: z.array(sharedRestHeaderSchema).max(20).optional().describe('Headers compartilhados aplicados (cifrados) em cada endpoint importado.'),
        enabled: z.boolean().optional().describe('Se true (padrão), endpoints entram ativos; se false, entram como rascunho.'),
        responsePolicy: z.enum(['metadata_only', 'redacted_body']).optional().describe('Política de resposta (padrão: "redacted_body").'),
        onSlugConflict: z.enum(['skip', 'rename']).optional().describe('Quando um slug já existe na conta: "skip" (padrão, preserva o existente) ou "rename" (gera sufixo -2, -3).'),
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    withAdminAudit(ctx, 'plugway_admin_import_api', async (input, adminUserId, traceId) => {
      if (!input.url && !input.document) {
        return fail('Informe "url" ou "document" para importar a API.', traceId);
      }

      let preview;
      let specUrl: string | null = null;
      let discoveredSpecs: { url: string; label: string }[] | undefined;
      try {
        if (input.url) {
          const discovered = await discoverApiSpecFromUrl(input.url, { headers: input.fetchHeaders });
          preview = discovered.preview;
          specUrl = discovered.specUrl;
          discoveredSpecs = discovered.preview.discoveredSpecs;
        } else {
          preview = parseApiSpec(input.document!);
        }
      } catch (err) {
        if (err instanceof SpecImportError || err instanceof NetworkPolicyError) {
          return fail(err.message, traceId);
        }
        return fail(`Não foi possível analisar a especificação: ${err instanceof Error ? err.message : String(err)}`, traceId);
      }

      const existingEndpoints = await prisma.restEndpoint.findMany({
        where: { userId: adminUserId },
        select: { slug: true },
      });
      const existingSlugs = new Set(existingEndpoints.map((e) => e.slug));

      if (input.dryRun) {
        const ops = preview.operations.slice(0, 200).map((op) => ({
          slug: op.slug,
          name: op.name,
          method: op.method,
          path: op.path,
          tags: op.tags,
          compatible: op.compatible,
          incompatibleReason: op.incompatibleReason,
          slugConflict: existingSlugs.has(op.slug),
          urlParamsCount: op.urlParams.length,
        }));
        return json(
          {
            dryRun: true,
            detectedFormat: preview.detectedFormat,
            detectedFramework: preview.detectedFramework,
            specUrl,
            ...(discoveredSpecs?.length ? { discoveredSpecs } : {}),
            serviceSuggestion: preview.serviceSuggestion,
            servers: preview.servers,
            authSchemes: preview.authSchemes,
            summary: preview.summary,
            warnings: preview.warnings,
            operationsShown: ops.length,
            operationsTotal: preview.operations.length,
            operations: ops,
          },
          traceId,
        );
      }

      // Seleciona operações compatíveis aplicando filtros opcionais
      const slugFilter = input.includeSlugs?.length ? new Set(input.includeSlugs.map((s) => s.trim().toLowerCase())) : null;
      const methodFilter = input.includeMethods?.length ? new Set(input.includeMethods) : null;
      const tagFilter = input.includeTags?.length ? new Set(input.includeTags.map((t) => t.trim().toLowerCase())) : null;

      const selectedOps = preview.operations.filter((op) => {
        if (!op.compatible) return false;
        if (slugFilter && !slugFilter.has(op.slug.toLowerCase())) return false;
        if (methodFilter && !methodFilter.has(op.method)) return false;
        if (tagFilter && !op.tags.some((t) => tagFilter.has(t.toLowerCase()))) return false;
        return true;
      });

      if (!selectedOps.length) {
        return fail(
          `Nenhum endpoint compatível encontrado para importar (total detectado: ${preview.operations.length}, compatíveis: ${preview.summary.compatible}).`,
          traceId,
        );
      }

      // Valida URL base
      const rawBaseUrl = input.baseUrl?.trim() || preview.serviceSuggestion.baseUrl || preview.servers[0] || '';
      if (!rawBaseUrl) {
        return fail('A especificação não informou URL base (servers). Passe o parâmetro "baseUrl".', traceId);
      }
      const parsedBase = await assertPublicUrl(rawBaseUrl);
      const normalizedBaseUrl = parsedBase.toString().replace(/\/+$/, '');
      const verifiedOrigins = new Set<string>([parsedBase.origin]);

      // Resolve ou cria RestService
      let targetService: { id: string; slug: string; name: string };
      if (input.serviceId) {
        const found = await prisma.restService.findFirst({
          where: { id: input.serviceId, userId: adminUserId },
          select: { id: true, slug: true, name: true },
        });
        if (!found) return fail('serviceId não encontrado na sua conta.', traceId);
        targetService = found;
      } else {
        const desiredSlug = input.serviceSlug?.trim().toLowerCase() || preview.serviceSuggestion.slug;
        if (!SLUG_RE.test(desiredSlug)) {
          return fail(`Slug da API inválido ("${desiredSlug}"). Informe "serviceSlug" com 2–40 chars (a-z, 0-9, hífen).`, traceId);
        }
        const existingSvc = await prisma.restService.findUnique({
          where: { userId_slug: { userId: adminUserId, slug: desiredSlug } },
          select: { id: true, slug: true, name: true },
        });
        if (existingSvc) {
          targetService = existingSvc;
        } else {
          let docsUrl: string | null = null;
          const rawDocs = preview.serviceSuggestion.docsUrl ?? input.url ?? null;
          if (rawDocs) {
            try {
              docsUrl = (await assertPublicUrl(rawDocs)).toString();
            } catch {
              docsUrl = null;
            }
          }
          targetService = await prisma.restService.create({
            data: {
              userId: adminUserId,
              slug: desiredSlug,
              name: input.serviceName?.trim() || preview.serviceSuggestion.name,
              description: input.serviceDescription?.trim() ?? preview.serviceSuggestion.description ?? '',
              baseUrl: normalizedBaseUrl,
              docsUrl,
              sourceFormat: preview.serviceSuggestion.sourceFormat ?? preview.detectedFormat,
            },
            select: { id: true, slug: true, name: true },
          });
        }
      }

      // Headers compartilhados cifrados
      const seenHeaders = new Set<string>();
      const cleanHeaders: RestHeaderSecret[] = [];
      for (const h of input.sharedHeaders ?? []) {
        const name = h.name.trim();
        if (!name) continue;
        const lower = name.toLowerCase();
        if (seenHeaders.has(lower)) return fail(`Cabeçalho compartilhado duplicado: ${name}`, traceId);
        seenHeaders.add(lower);
        cleanHeaders.push({
          name,
          value: h.value ?? '',
          secret: (h.secret ?? true) || SENSITIVE_HEADER_RE.test(name),
        });
      }
      const encryptedHeaders = encryptEndpointHeaders(cleanHeaders);

      const onConflict = input.onSlugConflict ?? 'skip';
      const enabled = input.enabled ?? true;
      const responsePolicy: RestResponsePolicy = input.responsePolicy ?? 'redacted_body';
      const usedSlugs = new Set<string>(existingSlugs);

      type ReadyRow = {
        slug: string;
        name: string;
        description: string;
        method: HttpMethod;
        url: string;
        urlParams: UrlParamMapping[];
        inputSchema: Record<string, unknown> | null;
        outputSchema: Record<string, unknown> | null;
      };
      const ready: ReadyRow[] = [];
      const failedItems: { slug: string; method: string; path: string; reason: string }[] = [];
      let skippedCount = 0;

      for (const op of selectedOps) {
        let slug = op.slug.trim().toLowerCase();
        if (!SLUG_RE.test(slug)) slug = toPlugwaySlug(slug || op.name, 'endpoint');

        if (usedSlugs.has(slug)) {
          if (onConflict === 'skip') {
            skippedCount++;
            continue;
          }
          slug = makeUniqueSlug(slug, usedSlugs);
        }

        const finalUrl = joinBaseAndPath(normalizedBaseUrl, op.path);
        try {
          const probe = assertNoHostPlaceholders(finalUrl);
          const parsed = parsePublicUrl(probe);
          if (!verifiedOrigins.has(parsed.origin)) {
            await assertPublicEndpointUrl(finalUrl);
            verifiedOrigins.add(parsed.origin);
          }
        } catch (err) {
          failedItems.push({ slug, method: op.method, path: op.path, reason: `URL inválida: ${(err as Error).message}` });
          continue;
        }

        const normalizedParams = normalizeUrlParams(op.urlParams);
        if (normalizedParams.length > 50) {
          failedItems.push({ slug, method: op.method, path: op.path, reason: 'Excede 50 parâmetros de URL.' });
          continue;
        }
        if (op.inputSchema && Buffer.byteLength(JSON.stringify(op.inputSchema)) > MAX_SCHEMA_BYTES) {
          failedItems.push({ slug, method: op.method, path: op.path, reason: 'inputSchema excede 64 KB.' });
          continue;
        }
        if (op.outputSchema && Buffer.byteLength(JSON.stringify(op.outputSchema)) > MAX_SCHEMA_BYTES) {
          failedItems.push({ slug, method: op.method, path: op.path, reason: 'outputSchema excede 64 KB.' });
          continue;
        }

        usedSlugs.add(slug);
        ready.push({
          slug,
          name: op.name.trim() || slug,
          description: op.description.trim(),
          method: op.method,
          url: finalUrl,
          urlParams: normalizedParams,
          inputSchema: op.inputSchema ?? null,
          outputSchema: op.outputSchema ?? null,
        });
      }

      // Inserção resiliente em lotes de 100 com fallback item-a-item
      const createdSlugs: string[] = [];
      const toRowData = (r: ReadyRow): Prisma.RestEndpointCreateManyInput => ({
        userId: adminUserId,
        serviceId: targetService.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        method: r.method,
        url: r.url,
        headers: encryptedHeaders,
        urlParams: r.urlParams as unknown as Prisma.InputJsonValue,
        inputSchema: r.inputSchema == null ? Prisma.JsonNull : (r.inputSchema as Prisma.InputJsonValue),
        outputSchema: r.outputSchema == null ? Prisma.JsonNull : (r.outputSchema as Prisma.InputJsonValue),
        timeoutMs: 15_000,
        responsePolicy,
        enabled,
      });

      for (let i = 0; i < ready.length; i += 100) {
        const chunk = ready.slice(i, i + 100);
        try {
          await prisma.restEndpoint.createMany({ data: chunk.map(toRowData) });
          for (const r of chunk) createdSlugs.push(r.slug);
        } catch {
          for (const r of chunk) {
            try {
              await prisma.restEndpoint.create({ data: toRowData(r) });
              createdSlugs.push(r.slug);
            } catch (err) {
              failedItems.push({
                slug: r.slug,
                method: r.method,
                path: r.url,
                reason: err instanceof Error ? err.message : 'Erro ao salvar endpoint.',
              });
            }
          }
        }
      }

      await ensureBuiltinTemplates().catch(() => undefined);
      await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);

      const restInst = await prisma.installation.findFirst({
        where: { userId: adminUserId, transport: 'builtin' },
        select: { id: true, slug: true },
      });

      return json(
        {
          ok: true,
          detectedFormat: preview.detectedFormat,
          detectedFramework: preview.detectedFramework,
          service: targetService,
          createdCount: createdSlugs.length,
          skippedCount,
          failedCount: failedItems.length,
          sampleSlugs: createdSlugs.slice(0, 50),
          ...(failedItems.length ? { failedItems: failedItems.slice(0, 30) } : {}),
          authSchemes: preview.authSchemes,
          serviceUrl: `${env.appUrl}/endpoints/services/${targetService.id}`,
          authConfigUrl: `${env.appUrl}/endpoints/services/${targetService.id}/auth`,
          plugwayRestInstalled: Boolean(restInst),
          ...(!restInst
            ? {
                hint: 'O conector nativo "plugway-rest" ainda não está instalado. Use plugway_admin_register_mcp({ source: "template", templateSlug: "plugway-rest" }) para expor esses endpoints via MCP.',
              }
            : {}),
        },
        traceId,
      );
    }),
  );

  // 8. Gerenciar APIs e Endpoints REST
  server.registerTool(
    'plugway_admin_manage_api',
    {
      title: '[Admin] Gerenciar APIs e endpoints REST',
      description:
        'Lista APIs e endpoints REST, cria uma API vazia, cria/atualiza um endpoint REST individual (incluindo urlParams, headers, schemas e pré/pós-chamadas) ou remove API/endpoint.',
      inputSchema: {
        action: z.enum(['list_apis', 'list_endpoints', 'create_api', 'upsert_endpoint', 'delete_endpoint', 'delete_api']),
        serviceId: z.string().uuid().optional().describe('UUID da API.'),
        serviceSlug: z.string().trim().toLowerCase().optional().describe('Slug da API.'),
        query: z.string().optional().describe('Filtro de busca para list_apis/list_endpoints.'),
        limit: z.number().int().min(1).max(100).optional().describe('Máximo de itens em list_endpoints (padrão: 30).'),
        offset: z.number().int().min(0).optional().describe('Deslocamento em list_endpoints (padrão: 0).'),
        // Campos de create_api
        name: z.string().trim().min(1).max(80).optional(),
        slug: z.string().trim().toLowerCase().optional(),
        description: z.string().trim().max(2000).optional(),
        baseUrl: z.string().trim().url().max(2000).optional(),
        docsUrl: z.string().trim().url().max(2000).optional(),
        deleteEndpoints: z.boolean().optional().describe('Em action="delete_api": se true, remove também os endpoints da API (padrão: false).'),
        // Campos de upsert_endpoint / delete_endpoint
        endpointId: z.string().uuid().optional(),
        method: httpMethodSchema.optional(),
        url: z.string().trim().max(2000).optional(),
        urlParams: urlParamsSchema.optional(),
        headers: z.array(sharedRestHeaderSchema).max(20).optional(),
        inputSchema: z.record(z.unknown()).nullable().optional(),
        outputSchema: z.record(z.unknown()).nullable().optional(),
        hooks: endpointHooksSchema.optional(),
        timeoutMs: z.number().int().min(1000).max(60000).optional(),
        responsePolicy: z.enum(['metadata_only', 'redacted_body']).optional(),
        useServiceAuth: z.boolean().optional(),
        enabled: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false },
    },
    withAdminAudit(ctx, 'plugway_admin_manage_api', async (input, adminUserId, traceId) => {
      if (input.action === 'list_apis') {
        const term = input.query?.trim().toLowerCase();
        const rows = await prisma.restService.findMany({
          where: { userId: adminUserId },
          include: { _count: { select: { endpoints: true } } },
          orderBy: { updatedAt: 'desc' },
        });
        const filtered = term
          ? rows.filter((s) => `${s.name} ${s.slug} ${s.baseUrl ?? ''}`.toLowerCase().includes(term))
          : rows;
        return json(
          {
            total: filtered.length,
            apis: filtered.map((s) => ({
              id: s.id,
              slug: s.slug,
              name: s.name,
              baseUrl: s.baseUrl,
              authType: s.authType,
              authStatus: s.authStatus,
              endpointCount: s._count.endpoints,
              serviceUrl: `${env.appUrl}/endpoints/services/${s.id}`,
              authConfigUrl: `${env.appUrl}/endpoints/services/${s.id}/auth`,
            })),
          },
          traceId,
        );
      }

      if (input.action === 'list_endpoints') {
        let resolvedServiceId = input.serviceId;
        if (!resolvedServiceId && input.serviceSlug) {
          const svc = await prisma.restService.findUnique({
            where: { userId_slug: { userId: adminUserId, slug: input.serviceSlug } },
            select: { id: true },
          });
          if (!svc) return fail(`API "${input.serviceSlug}" não encontrada.`, traceId);
          resolvedServiceId = svc.id;
        }
        const term = input.query?.trim();
        const where: Prisma.RestEndpointWhereInput = {
          userId: adminUserId,
          ...(resolvedServiceId ? { serviceId: resolvedServiceId } : {}),
          ...(term
            ? {
                OR: [
                  { name: { contains: term, mode: 'insensitive' } },
                  { slug: { contains: term, mode: 'insensitive' } },
                  { url: { contains: term, mode: 'insensitive' } },
                ],
              }
            : {}),
        };
        const [total, items] = await Promise.all([
          prisma.restEndpoint.count({ where }),
          prisma.restEndpoint.findMany({
            where,
            select: { id: true, slug: true, name: true, method: true, url: true, enabled: true, serviceId: true, updatedAt: true },
            orderBy: [{ enabled: 'desc' }, { slug: 'asc' }],
            take: input.limit ?? 30,
            skip: input.offset ?? 0,
          }),
        ]);
        return json({ total, count: items.length, endpoints: items }, traceId);
      }

      if (input.action === 'create_api') {
        if (!input.name?.trim()) return fail('Informe "name" para criar a API.', traceId);
        const slug = input.slug?.trim().toLowerCase() || toPlugwaySlug(input.name, 'api');
        if (!SLUG_RE.test(slug)) return fail('Slug da API inválido.', traceId);
        const clash = await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug } } });
        if (clash) return fail(`Já existe uma API com slug "${slug}".`, traceId);

        const baseUrl = input.baseUrl ? (await assertPublicUrl(input.baseUrl)).toString().replace(/\/+$/, '') : null;
        const docsUrl = input.docsUrl ? (await assertPublicUrl(input.docsUrl)).toString() : null;
        const created = await prisma.restService.create({
          data: {
            userId: adminUserId,
            slug,
            name: input.name.trim(),
            description: input.description ?? '',
            baseUrl,
            docsUrl,
            sourceFormat: 'manual',
          },
          select: { id: true, slug: true, name: true, baseUrl: true },
        });
        return json(
          {
            ok: true,
            api: created,
            serviceUrl: `${env.appUrl}/endpoints/services/${created.id}`,
            authConfigUrl: `${env.appUrl}/endpoints/services/${created.id}/auth`,
          },
          traceId,
        );
      }

      if (input.action === 'delete_api') {
        if (!input.serviceId && !input.serviceSlug) return fail('Informe serviceId ou serviceSlug.', traceId);
        const svc = input.serviceId
          ? await prisma.restService.findFirst({ where: { id: input.serviceId, userId: adminUserId } })
          : await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.serviceSlug! } } });
        if (!svc) return fail('API não encontrada.', traceId);
        if (input.deleteEndpoints) {
          await prisma.$transaction([
            prisma.restEndpoint.deleteMany({ where: { userId: adminUserId, serviceId: svc.id } }),
            prisma.restService.delete({ where: { id: svc.id } }),
          ]);
        } else {
          await prisma.restService.delete({ where: { id: svc.id } });
        }
        await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);
        return json({ ok: true, deletedApiId: svc.id, slug: svc.slug, deletedEndpoints: Boolean(input.deleteEndpoints) }, traceId);
      }

      if (input.action === 'delete_endpoint') {
        if (!input.endpointId && !input.slug) return fail('Informe endpointId ou slug.', traceId);
        const ep = input.endpointId
          ? await prisma.restEndpoint.findFirst({ where: { id: input.endpointId, userId: adminUserId } })
          : await prisma.restEndpoint.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.slug! } } });
        if (!ep) return fail('Endpoint não encontrado.', traceId);
        await prisma.restEndpoint.delete({ where: { id: ep.id } });
        await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);
        return json({ ok: true, deletedEndpointId: ep.id, slug: ep.slug }, traceId);
      }

      // action === 'upsert_endpoint'
      const existing = input.endpointId
        ? await prisma.restEndpoint.findFirst({ where: { id: input.endpointId, userId: adminUserId } })
        : input.slug
          ? await prisma.restEndpoint.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.slug } } })
          : null;

      let resolvedServiceId: string | null | undefined = undefined;
      if (input.serviceId) {
        const svc = await prisma.restService.findFirst({ where: { id: input.serviceId, userId: adminUserId }, select: { id: true } });
        if (!svc) return fail('serviceId não encontrado.', traceId);
        resolvedServiceId = svc.id;
      } else if (input.serviceSlug) {
        const svc = await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.serviceSlug } }, select: { id: true } });
        if (!svc) return fail(`API "${input.serviceSlug}" não encontrada.`, traceId);
        resolvedServiceId = svc.id;
      }

      const finalUrl = input.url ?? existing?.url;
      if (!finalUrl) return fail('Informe "url" do endpoint.', traceId);
      assertNoHostPlaceholders(finalUrl);
      await assertPublicEndpointUrl(finalUrl);

      const cleanHeaders = input.headers
        ? encryptEndpointHeaders(
            input.headers
              .filter((h) => h.name.trim())
              .map((h) => ({
                name: h.name.trim(),
                value: h.value ?? '',
                secret: (h.secret ?? true) || SENSITIVE_HEADER_RE.test(h.name.trim()),
              })),
          )
        : undefined;

      const normalizedParams = input.urlParams ? normalizeUrlParams(input.urlParams) : undefined;

      if (existing) {
        const updated = await prisma.restEndpoint.update({
          where: { id: existing.id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.method !== undefined ? { method: input.method } : {}),
            ...(input.url !== undefined ? { url: input.url } : {}),
            ...(resolvedServiceId !== undefined ? { serviceId: resolvedServiceId } : {}),
            ...(cleanHeaders !== undefined ? { headers: cleanHeaders } : {}),
            ...(normalizedParams !== undefined ? { urlParams: normalizedParams as unknown as Prisma.InputJsonValue } : {}),
            ...(input.inputSchema !== undefined
              ? { inputSchema: input.inputSchema === null ? Prisma.JsonNull : (input.inputSchema as Prisma.InputJsonValue) }
              : {}),
            ...(input.outputSchema !== undefined
              ? { outputSchema: input.outputSchema === null ? Prisma.JsonNull : (input.outputSchema as Prisma.InputJsonValue) }
              : {}),
            ...(input.hooks !== undefined ? { hooks: input.hooks as unknown as Prisma.InputJsonValue } : {}),
            ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
            ...(input.responsePolicy !== undefined ? { responsePolicy: input.responsePolicy } : {}),
            ...(input.useServiceAuth !== undefined ? { useServiceAuth: input.useServiceAuth } : {}),
            ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          },
          select: { id: true, slug: true, name: true, method: true, url: true, enabled: true, serviceId: true },
        });
        await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);
        return json({ ok: true, operation: 'updated', endpoint: updated, endpointUrl: `${env.appUrl}/endpoints/${updated.id}` }, traceId);
      }

      if (!input.name?.trim()) return fail('Informe "name" para criar o endpoint.', traceId);
      const slug = input.slug?.trim().toLowerCase() || toPlugwaySlug(input.name, 'endpoint');
      if (!SLUG_RE.test(slug)) return fail('Slug do endpoint inválido.', traceId);

      const created = await prisma.restEndpoint.create({
        data: {
          userId: adminUserId,
          serviceId: resolvedServiceId ?? null,
          slug,
          name: input.name.trim(),
          description: input.description ?? '',
          method: input.method ?? 'GET',
          url: finalUrl,
          headers: cleanHeaders ?? encryptEndpointHeaders([]),
          urlParams: (normalizedParams ?? []) as unknown as Prisma.InputJsonValue,
          inputSchema: input.inputSchema == null ? Prisma.JsonNull : (input.inputSchema as Prisma.InputJsonValue),
          outputSchema: input.outputSchema == null ? Prisma.JsonNull : (input.outputSchema as Prisma.InputJsonValue),
          hooks: (input.hooks ?? { pre: [], post: [] }) as unknown as Prisma.InputJsonValue,
          timeoutMs: input.timeoutMs ?? 15_000,
          responsePolicy: input.responsePolicy ?? 'redacted_body',
          useServiceAuth: input.useServiceAuth ?? true,
          enabled: input.enabled ?? true,
        },
        select: { id: true, slug: true, name: true, method: true, url: true, enabled: true, serviceId: true },
      });
      await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);
      return json({ ok: true, operation: 'created', endpoint: created, endpointUrl: `${env.appUrl}/endpoints/${created.id}` }, traceId);
    }),
  );
}
