import { randomUUID } from 'node:crypto';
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
  decryptJson,
  isReservedOfficialSlug,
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
  resolveConnectorLogoInput,
  resolvePackageRef,
  stopStdio,
  toPlugwaySlug,
  urlParamsSchema,
  hiddenQueryParamsError,
  validateConfigValues,
  validatePackageRef,
  type CachedTool,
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

export const PLUGWAY_ADMIN_SLUG = 'plugway-admin';
export const PLUGWAY_ADMIN_NAME = 'Plugway Admin';
export const PLUGWAY_ADMIN_DESCRIPTION =
  'Administração do Plugway: publicar e moderar MCPs no catálogo, cadastrar/gerenciar conectores, importar APIs por URL e gerenciar endpoints REST.';

export const ADMIN_INSTRUCTIONS_ADDENDUM = `
Esta credencial também libera o MCP administrativo "${PLUGWAY_ADMIN_SLUG}" (via list_mcp_tools / call_mcp_tool) para publicar e moderar MCPs no catálogo, cadastrar/gerenciar conectores, importar APIs por URL e gerenciar endpoints REST.`;

export const ADMIN_TOOL_NAMES = [
  'list_catalog',
  'publish_catalog_mcp',
  'manage_catalog_mcp',
  'update_connector_category',
  'list_mcps',
  'register_mcp',
  'manage_mcp',
  'import_api',
  'manage_api',
] as const;

export type AdminToolName = (typeof ADMIN_TOOL_NAMES)[number];

export interface AdminToolContext {
  grantId: string;
  userId: string;
  role?: 'user' | 'admin';
  allowAdminTools?: boolean;
}

/** Definição das tools administrativas expostas por trás de list_mcp_tools / call_mcp_tool no MCP "plugway-admin". */
export const ADMIN_CACHED_TOOLS: CachedTool[] = [
  {
    name: 'list_catalog',
    description:
      'Lista ou busca conectores (MCPs) no catálogo do Plugway (aprovados, em revisão ou recusados) com ID, slug, pacote/URL, configSchema e contagem de instalações. / List or search MCP catalog templates.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filtro opcional por nome, slug ou descrição.' },
        status: { type: 'string', enum: ['approved', 'pending', 'rejected', 'all'], description: 'Status no catálogo (padrão: approved).' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Máximo de resultados (padrão: 30).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'publish_catalog_mcp',
    description:
      'Publica um novo MCP (pacote stdio npm/PyPI ou servidor remoto HTTP/SSE) ou nova versão (supersedesId) diretamente no catálogo do Plugway com aprovação automática. / Publish MCP to catalog.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      required: ['name', 'transport'],
      properties: {
        name: { type: 'string', description: 'Nome de exibição do conector (2–80 chars, ex.: "Linear").' },
        slug: { type: 'string', description: 'Slug 2–40 chars (a-z, 0-9, hífen). Gerado automaticamente do nome se omitido.' },
        description: { type: 'string', description: 'Descrição curta do conector.' },
        transport: { type: 'string', enum: ['stdio', 'http', 'sse'], description: 'Tipo: stdio (npm/PyPI), http (Streamable HTTP) ou sse.' },
        runtime: { type: 'string', enum: ['node', 'python'], description: 'Obrigatório quando transport="stdio".' },
        packageRef: { type: 'string', description: 'Obrigatório quando transport="stdio" (ex.: "@modelcontextprotocol/server-github" ou "pkg@1.2.3").' },
        command: { type: 'string', description: 'Executável dentro do pacote (opcional, útil para Python uvx).' },
        args: { type: 'array', items: { type: 'string' }, description: 'Argumentos fixos para stdio.' },
        url: { type: 'string', description: 'URL HTTPS pública do MCP (obrigatório quando transport="http" ou "sse").' },
        upstreamAuth: { type: 'string', enum: ['none', 'headers', 'oauth'], description: 'Autenticação do MCP remoto (padrão: none).' },
        oauthScopes: { type: 'string', description: 'Escopos OAuth padrão separados por espaço.' },
        configSchema: {
          type: 'array',
          description: 'Campos de configuração preenchidos ao instalar.',
          items: {
            type: 'object',
            required: ['key', 'label', 'target'],
            properties: {
              key: { type: 'string' },
              label: { type: 'string' },
              description: { type: 'string' },
              required: { type: 'boolean' },
              secret: { type: 'boolean' },
              target: { type: 'string', enum: ['env', 'header', 'arg'] },
              name: { type: 'string' },
            },
          },
        },
        visibility: { type: 'string', enum: ['public', 'private'], description: 'Visibilidade no catálogo (padrão: public).' },
        logoUrl: { type: 'string', description: 'Logo opcional: URL pública de imagem (https://...) ou data URI base64 (JPG, PNG, SVG, WebP ou AVIF até 512 KB).' },
        supersedesId: { type: 'string', description: 'UUID da versão anterior no catálogo ao publicar uma atualização.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'manage_catalog_mcp',
    description:
      'Aprova, recusa (com nota), atualiza logo (por URL de imagem ou data URI) ou exclui um conector do catálogo do Plugway. / Approve, reject, update logo or delete a catalog MCP.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        templateId: { type: 'string', description: 'UUID do template no catálogo.' },
        slug: { type: 'string', description: 'Slug do template (alternativa a templateId).' },
        action: { type: 'string', enum: ['approve', 'reject', 'update_logo', 'delete'] },
        note: { type: 'string', description: 'Motivo (obrigatório quando action="reject").' },
        logoUrl: { type: ['string', 'null'], description: 'URL pública de imagem (https://...), data URI base64 (JPG/PNG/SVG/WebP/AVIF até 512 KB) ou null para remover.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'update_connector_category',
    description: 'Atualiza a categoria de um conector do catálogo. Use list_catalog para obter o UUID.',
    annotations: { readOnlyHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        connectorId: { type: 'string', format: 'uuid' },
        category: { type: 'string', minLength: 1, maxLength: 80 },
      },
      required: ['connectorId', 'category'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_mcps',
    description:
      'Lista todos os conectores (MCPs) instalados na sua conta do Plugway com status, contagem de tools, erros e se estão liberados na credencial atual. / List installed MCP connectors.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filtro opcional por nome, slug ou URL.' },
        status: { type: 'string', enum: ['all', 'pending', 'ok', 'error', 'needs_auth', 'disabled'], description: 'Filtrar por status (padrão: all).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'register_mcp',
    description:
      'Cadastra/instala um novo conector MCP na conta: a partir do catálogo (source="template") ou servidor remoto personalizado por URL (source="remote"). Opcionalmente já vincula à credencial atual (attachToCurrentGrant=true). / Register or install MCP connector.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      required: ['source'],
      properties: {
        source: { type: 'string', enum: ['template', 'remote'], description: '"template" (catálogo) ou "remote" (servidor HTTP/SSE por URL).' },
        templateId: { type: 'string', description: 'UUID do template (quando source="template").' },
        templateSlug: { type: 'string', description: 'Slug do template aprovado no catálogo (alternativa a templateId).' },
        url: { type: 'string', description: 'URL HTTPS pública do servidor MCP remoto (quando source="remote").' },
        transport: { type: 'string', enum: ['http', 'sse'], description: 'Transporte do MCP remoto (padrão: http).' },
        name: { type: 'string', description: 'Nome do conector (obrigatório em source="remote").' },
        slug: { type: 'string', description: 'Slug 2–40 chars (gerado automaticamente se omitido).' },
        logoUrl: { type: 'string', description: 'Logo opcional: URL pública de imagem (https://...) ou data URI base64 (JPG, PNG, SVG, WebP ou AVIF até 512 KB).' },
        values: { type: 'object', additionalProperties: { type: 'string' }, description: 'Valores de configuração exigidos pelo configSchema do template.' },
        upstreamAuth: { type: 'string', enum: ['none', 'headers', 'oauth'], description: 'Autenticação para source="remote" (padrão: none).' },
        headers: {
          type: 'array',
          description: 'Headers fixos quando source="remote" e upstreamAuth="headers".',
          items: { type: 'object', required: ['name', 'value'], properties: { name: { type: 'string' }, value: { type: 'string' } } },
        },
        oauthClient: {
          type: 'object',
          properties: { clientId: { type: 'string' }, clientSecret: { type: 'string' } },
        },
        oauthScopes: { type: 'string' },
        endpointIds: { type: 'array', items: { type: 'string' }, description: 'IDs de endpoints REST para restringir o conector plugway-rest.' },
        attachToCurrentGrant: { type: 'boolean', description: 'Se true (padrão), já libera o conector na credencial atual.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'manage_mcp',
    description:
      'Atualiza configuração/logo (por URL de imagem ou data URI), força descoberta de tools (refresh), ativa/desativa, vincula/desvincula da credencial atual ou remove um conector instalado. / Manage installed MCP connector.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        installationId: { type: 'string', description: 'UUID da instalação.' },
        slug: { type: 'string', description: 'Slug da instalação (alternativa a installationId).' },
        action: { type: 'string', enum: ['refresh', 'enable', 'disable', 'update', 'delete', 'attach_grant', 'detach_grant'] },
        name: { type: 'string' },
        newSlug: { type: 'string' },
        url: { type: 'string' },
        logoUrl: { type: ['string', 'null'], description: 'URL pública de imagem (https://...), data URI base64 (JPG/PNG/SVG/WebP/AVIF até 512 KB) ou null para remover.' },
        values: { type: 'object', additionalProperties: { type: 'string' } },
        headers: {
          type: 'array',
          items: { type: 'object', required: ['name', 'value'], properties: { name: { type: 'string' }, value: { type: 'string' } } },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'import_api',
    description:
      'Descobre (dryRun=true) ou importa (dryRun=false) uma API REST completa a partir de uma URL (OpenAPI, Swagger, Postman, Scribe, Redoc, Scalar, ReadMe ou docs) ou documento JSON/YAML bruto, criando/reutilizando a API e os endpoints automaticamente. / Import REST API from URL or spec.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL da especificação OpenAPI/Swagger/Postman ou página de documentação da API.' },
        document: { type: 'string', description: 'Alternativa à URL: conteúdo bruto JSON ou YAML da especificação.' },
        fetchHeaders: { type: 'object', additionalProperties: { type: 'string' }, description: 'Headers opcionais usados apenas ao baixar a URL.' },
        dryRun: { type: 'boolean', description: 'Se true, apenas analisa e retorna preview sem gravar no banco (padrão: false).' },
        serviceId: { type: 'string', description: 'UUID de uma API existente para anexar os endpoints.' },
        serviceName: { type: 'string', description: 'Nome personalizado da API.' },
        serviceSlug: { type: 'string', description: 'Slug personalizado da API (reutiliza existente se já houver).' },
        serviceDescription: { type: 'string' },
        baseUrl: { type: 'string', description: 'URL base da API (sobrescreve o server detectado).' },
        includeSlugs: { type: 'array', items: { type: 'string' }, description: 'Importar somente operações com esses slugs.' },
        includeMethods: { type: 'array', items: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] } },
        includeTags: { type: 'array', items: { type: 'string' } },
        sharedHeaders: {
          type: 'array',
          description: 'Headers compartilhados aplicados (cifrados) em cada endpoint importado.',
          items: {
            type: 'object',
            required: ['name'],
            properties: { name: { type: 'string' }, value: { type: 'string' }, secret: { type: 'boolean' } },
          },
        },
        enabled: { type: 'boolean', description: 'Se true (padrão), endpoints entram ativos.' },
        responsePolicy: { type: 'string', enum: ['metadata_only', 'redacted_body'], description: 'Padrão: redacted_body.' },
        onSlugConflict: { type: 'string', enum: ['skip', 'rename'], description: 'Em conflito de slug: skip (padrão) ou rename.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'manage_api',
    description:
      'Lista APIs e endpoints REST, cria API vazia, cria/atualiza endpoint REST individual (urlParams, headers, schemas, pré/pós-chamadas) ou remove API/endpoint. / List, create, update or delete REST APIs and endpoints.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list_apis', 'list_endpoints', 'create_api', 'upsert_endpoint', 'delete_endpoint', 'delete_api'] },
        serviceId: { type: 'string' },
        serviceSlug: { type: 'string' },
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        offset: { type: 'integer', minimum: 0 },
        name: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        baseUrl: { type: 'string' },
        docsUrl: { type: 'string' },
        deleteEndpoints: { type: 'boolean' },
        endpointId: { type: 'string' },
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
        url: { type: 'string' },
        urlParams: { type: 'array', items: { type: 'object' } },
        headers: {
          type: 'array',
          items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, value: { type: 'string' }, secret: { type: 'boolean' } } },
        },
        inputSchema: { type: ['object', 'null'] },
        outputSchema: { type: ['object', 'null'] },
        hooks: { type: 'object', description: 'Pré-chamadas e pós-chamadas ({ pre: [...], post: [...] }).' },
        timeoutMs: { type: 'integer', minimum: 1000, maximum: 60000 },
        responsePolicy: { type: 'string', enum: ['metadata_only', 'redacted_body'] },
        useServiceAuth: { type: 'boolean' },
        enabled: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
];

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function fail(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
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

const listCatalogInput = z.object({
  query: z.string().optional(),
  status: z.enum(['approved', 'pending', 'rejected', 'all']).optional().default('approved'),
  limit: z.number().int().min(1).max(100).optional().default(30),
});

const publishCatalogInput = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().optional(),
  description: z.string().trim().max(2000).optional(),
  transport: z.enum(['stdio', 'http', 'sse']),
  runtime: z.enum(['node', 'python']).optional(),
  packageRef: z.string().trim().max(300).optional(),
  command: z.string().trim().max(120).optional(),
  args: z.array(z.string().max(500)).max(30).optional(),
  url: z.string().trim().url().max(2000).optional(),
  upstreamAuth: z.enum(['none', 'headers', 'oauth']).optional(),
  oauthScopes: z.string().trim().max(1000).optional(),
  configSchema: configSchemaSchema.optional(),
  visibility: z.enum(['public', 'private']).optional(),
  logoUrl: z.string().max(750_000).optional(),
  supersedesId: z.string().uuid().optional(),
});

const manageCatalogInput = z.object({
  templateId: z.string().uuid().optional(),
  slug: z.string().trim().toLowerCase().optional(),
  action: z.enum(['approve', 'reject', 'update_logo', 'delete']),
  note: z.string().trim().max(2000).optional(),
  logoUrl: z.string().max(750_000).nullable().optional(),
});

const listMcpsInput = z.object({
  query: z.string().optional(),
  status: z.enum(['all', 'pending', 'ok', 'error', 'needs_auth', 'disabled']).optional().default('all'),
});

const registerMcpInput = z.object({
  source: z.enum(['template', 'remote']),
  templateId: z.string().uuid().optional(),
  templateSlug: z.string().trim().toLowerCase().optional(),
  url: z.string().trim().url().max(2000).optional(),
  transport: z.enum(['http', 'sse']).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  slug: z.string().trim().toLowerCase().optional(),
  logoUrl: z.string().max(750_000).optional(),
  values: z.record(z.string().max(8192)).optional(),
  upstreamAuth: z.enum(['none', 'headers', 'oauth']).optional(),
  headers: z.array(headerItemSchema).max(20).optional(),
  oauthClient: oauthClientInputSchema.optional(),
  oauthScopes: z.string().trim().max(1000).optional(),
  endpointIds: z.array(z.string().uuid()).max(500).optional(),
  attachToCurrentGrant: z.boolean().optional(),
});

const manageMcpInput = z.object({
  installationId: z.string().uuid().optional(),
  slug: z.string().trim().toLowerCase().optional(),
  action: z.enum(['refresh', 'enable', 'disable', 'update', 'delete', 'attach_grant', 'detach_grant']),
  name: z.string().trim().min(1).max(80).optional(),
  newSlug: z.string().trim().toLowerCase().optional(),
  url: z.string().trim().url().max(2000).optional(),
  logoUrl: z.string().max(750_000).nullable().optional(),
  values: z.record(z.string().max(8192)).optional(),
  headers: z.array(headerItemSchema).max(20).optional(),
});

const importApiInput = z.object({
  url: z.string().trim().url().max(2000).optional(),
  document: z.string().optional(),
  fetchHeaders: z.record(z.string().max(4096)).optional(),
  dryRun: z.boolean().optional(),
  serviceId: z.string().uuid().optional(),
  serviceName: z.string().trim().min(1).max(80).optional(),
  serviceSlug: z.string().trim().toLowerCase().optional(),
  serviceDescription: z.string().trim().max(2000).optional(),
  baseUrl: z.string().trim().url().max(2000).optional(),
  includeSlugs: z.array(z.string()).max(1000).optional(),
  includeMethods: z.array(httpMethodSchema).optional(),
  includeTags: z.array(z.string()).optional(),
  sharedHeaders: z.array(sharedRestHeaderSchema).max(20).optional(),
  enabled: z.boolean().optional(),
  responsePolicy: z.enum(['metadata_only', 'redacted_body']).optional(),
  onSlugConflict: z.enum(['skip', 'rename']).optional(),
});

const manageApiInput = z.object({
  action: z.enum(['list_apis', 'list_endpoints', 'create_api', 'upsert_endpoint', 'delete_endpoint', 'delete_api']),
  serviceId: z.string().uuid().optional(),
  serviceSlug: z.string().trim().toLowerCase().optional(),
  query: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  slug: z.string().trim().toLowerCase().optional(),
  description: z.string().trim().max(2000).optional(),
  baseUrl: z.string().trim().url().max(2000).optional(),
  docsUrl: z.string().trim().url().max(2000).optional(),
  deleteEndpoints: z.boolean().optional(),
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
});

function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
}

/**
 * Executa uma tool do MCP virtual "plugway-admin" chamado via call_mcp_tool.
 * Revalida no banco (defense-in-depth) que o usuário é admin ativo E a credencial tem allowAdminTools=true.
 */
export async function callAdminTool(
  ctx: AdminToolContext,
  tool: string,
  rawArgs: Record<string, unknown> = {},
): Promise<CallToolResult> {
  const [user, grant] = await Promise.all([
    prisma.user.findUnique({
      where: { id: ctx.userId },
      select: { id: true, role: true, suspendedAt: true },
    }),
    prisma.accessGrant.findFirst({
      where: { id: ctx.grantId, userId: ctx.userId },
      select: { id: true, allowAdminTools: true, revokedAt: true },
    }),
  ]);
  if (!user || user.role !== 'admin' || user.suspendedAt) {
    return fail('Acesso negado: esta ferramenta está disponível apenas para administradores ativos do Plugway.');
  }
  if (!grant || grant.revokedAt || !grant.allowAdminTools) {
    return fail(
      'Acesso negado: esta credencial não possui permissão de administração MCP. Ative "Administração do Plugway via MCP" na credencial.',
    );
  }
  const adminUserId = user.id;

  try {
    switch (tool) {
      case 'list_catalog': {
        const parsed = listCatalogInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const { query, status, limit } = parsed.data;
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
            category: true,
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
        return json({
          total: rows.length,
          templates: rows.map(({ _count, logoUrl, ...t }) => ({
            ...t,
            hasLogo: Boolean(logoUrl),
            installCount: _count.installations,
          })),
        });
      }

      case 'publish_catalog_mcp': {
        const parsed = publishCatalogInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const input = parsed.data;
        const slug = input.slug ? input.slug.trim().toLowerCase() : toPlugwaySlug(input.name, 'mcp');
        if (!SLUG_RE.test(slug)) return fail('Slug inválido. Use 2–40 letras minúsculas, números ou hífen.');
        if (input.command && !/^[\w.-]*$/.test(input.command)) return fail('Comando inválido.');
        if (input.oauthScopes && !/^[\w:./ -]*$/.test(input.oauthScopes)) return fail('Escopos OAuth inválidos.');

        let validatedLogo: string | null = null;
        if (input.logoUrl) {
          validatedLogo = await resolveConnectorLogoInput(input.logoUrl);
        }

        let resolvedPackageRef: string | null = null;
        let validatedUrl: string | null = null;
        const upstreamAuth = input.upstreamAuth ?? 'none';

        if (input.transport === 'stdio') {
          if (!input.runtime) return fail('Informe "runtime" ("node" ou "python") para transport="stdio".');
          if (!input.packageRef) return fail('Informe "packageRef" para transport="stdio".');
          if (upstreamAuth === 'oauth') return fail('OAuth só vale para MCP remoto (http/sse).');
          if (!isBarePackageRef(input.runtime, input.packageRef)) {
            const preErr = validatePackageRef(input.runtime, input.packageRef);
            if (preErr) return fail(`Pacote inválido: ${preErr}`);
          }
          resolvedPackageRef = await resolvePackageRef(input.runtime, input.packageRef);
          const postErr = validatePackageRef(input.runtime, resolvedPackageRef);
          if (postErr) return fail(`Pacote inválido: ${postErr}`);
        } else {
          if (!input.url) return fail('Informe "url" para MCP remoto (http/sse).');
          await assertPublicUrl(input.url);
          validatedUrl = input.url;
        }

        if (isReservedOfficialSlug(slug)) return fail(`O slug "${slug}" pertence a um conector oficial do Plugway.`);
        let category: string | undefined;
        if (input.supersedesId) {
          const prev = await prisma.template.findUnique({ where: { id: input.supersedesId }, select: { category: true, official: true } });
          if (!prev) return fail('Versão anterior (supersedesId) não encontrada.');
          if (prev.official) return fail('Conectores oficiais não recebem versões pela comunidade.');
          category = prev.category;
        }

        const created = await prisma.template.create({
          data: {
            name: input.name,
            slug,
            description: input.description ?? '',
            category,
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
        return json({
          ok: true,
          template: { ...created, hasLogo: Boolean(validatedLogo) },
          catalogUrl: `${env.appUrl}/installations`,
          next: `Use call_mcp_tool({ mcp: "plugway-admin", tool: "register_mcp", arguments: { source: "template", templateId: "${created.id}" } }) para instalar agora.`,
        });
      }

      case 'update_connector_category': {
        const parsed = z.object({ connectorId: z.string().uuid(), category: z.string().trim().min(1).max(80) }).safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const { connectorId, category } = parsed.data;
        // RN-OC-044: oficiais são definidos no código.
        const result = await prisma.template.updateMany({ where: { id: connectorId, official: false }, data: { category } });
        return result.count ? json({ ok: true, connectorId, category }) : fail('Conector não encontrado no catálogo.');
      }

      case 'manage_catalog_mcp': {
        const parsed = manageCatalogInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const { templateId, slug, action, note, logoUrl } = parsed.data;
        if (!templateId && !slug) return fail('Informe templateId ou slug.');
        const t = templateId
          ? await prisma.template.findUnique({ where: { id: templateId } })
          : await prisma.template.findFirst({ where: { slug }, orderBy: { createdAt: 'desc' } });
        if (!t) return fail('Template não encontrado no catálogo.');
        if (t.official) return fail('Conectores oficiais são definidos no código do Plugway e não podem ser alterados por aqui.');

        if (action === 'approve' || action === 'reject') {
          if (t.transport === 'builtin') return fail('Tools oficiais do Plugway não podem ser recusadas/moderadas.');
          if (action === 'reject' && !note) return fail('Informe "note" explicando o motivo da recusa.');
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
          return json({ ok: true, template: updated });
        }

        if (action === 'update_logo') {
          const nextLogo = logoUrl !== null && logoUrl !== undefined ? await resolveConnectorLogoInput(logoUrl) : null;
          const updated = await prisma.template.update({
            where: { id: t.id },
            data: { logoUrl: nextLogo },
            select: { id: true, name: true, slug: true, logoUrl: true },
          });
          return json({ ok: true, id: updated.id, slug: updated.slug, hasLogo: Boolean(updated.logoUrl) });
        }

        if (t.transport === 'builtin') return fail('Tools oficiais do Plugway não podem ser excluídas.');
        const insts = await prisma.installation.findMany({ where: { templateId: t.id }, select: { id: true, transport: true } });
        await Promise.all(insts.map((i) => disconnectInstallation(i)));
        await prisma.$transaction([
          prisma.installation.deleteMany({ where: { templateId: t.id } }),
          prisma.template.delete({ where: { id: t.id } }),
        ]);
        return json({ ok: true, deletedId: t.id, slug: t.slug, removedInstallations: insts.length });
      }

      case 'list_mcps': {
        const parsed = listMcpsInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const { query, status } = parsed.data;
        const term = query?.trim().toLowerCase();
        const [rows, grantLinks] = await Promise.all([
          prisma.installation.findMany({
            where: { userId: adminUserId, ...(status !== 'all' ? { status } : {}) },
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
        return json({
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
        });
      }

      case 'register_mcp': {
        const parsed = registerMcpInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const input = parsed.data;
        if (input.oauthScopes && !/^[\w:./ -]*$/.test(input.oauthScopes)) return fail('Escopos OAuth inválidos.');

        let validatedLogo: string | null = null;
        if (input.logoUrl) {
          validatedLogo = await resolveConnectorLogoInput(input.logoUrl);
        }

        let data: Prisma.InstallationUncheckedCreateInput;
        if (input.source === 'template') {
          if (input.templateSlug === 'plugway-rest') await ensureBuiltinTemplates();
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
          if (!t) return fail('Template não encontrado ou não aprovado no catálogo.');

          const resolvedName = input.name?.trim() || t.name;
          const resolvedSlug = input.slug?.trim().toLowerCase() || t.slug;
          if (!SLUG_RE.test(resolvedSlug)) return fail('Slug inválido. Use 2–40 letras minúsculas, números ou hífen.');
          const existing = await prisma.installation.findUnique({ where: { userId_slug: { userId: adminUserId, slug: resolvedSlug } } });
          if (existing) return fail(`Já existe um conector instalado com o slug "${resolvedSlug}". Informe outro "slug".`);

          const values = input.values ?? {};
          const valErrors = validateConfigValues(t.configSchema, values);
          if (Object.keys(valErrors).length) {
            return fail(`Campos obrigatórios ausentes/inválidos: ${Object.entries(valErrors).map(([k, v]) => `${k} (${v})`).join(', ')}`);
          }

          let endpointIds: string[] | undefined;
          if (t.transport === 'builtin' && input.endpointIds?.length) {
            const unique = [...new Set(input.endpointIds)];
            const count = await prisma.restEndpoint.count({ where: { userId: adminUserId, id: { in: unique } } });
            if (count !== unique.length) return fail('Um ou mais endpointIds informados não existem na sua conta.');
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
          if (!input.url) return fail('Informe "url" quando source="remote".');
          if (!input.name?.trim()) return fail('Informe "name" quando source="remote".');
          await assertPublicUrl(input.url);

          const resolvedName = input.name.trim();
          const resolvedSlug = input.slug?.trim().toLowerCase() || toPlugwaySlug(resolvedName, 'mcp');
          if (!SLUG_RE.test(resolvedSlug)) return fail('Slug inválido. Use 2–40 letras minúsculas, números ou hífen.');
          const existing = await prisma.installation.findUnique({ where: { userId_slug: { userId: adminUserId, slug: resolvedSlug } } });
          if (existing) return fail(`Já existe um conector instalado com o slug "${resolvedSlug}". Informe outro "slug".`);

          data = {
            userId: adminUserId,
            slug: resolvedSlug,
            name: resolvedName,
            logoUrl: validatedLogo,
            transport: input.transport ?? 'http',
            url: input.url,
            upstreamAuth: input.upstreamAuth ?? 'none',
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
          void refreshToolCache(inst.id).catch(() => undefined);
        } else {
          await refreshToolCache(inst.id).catch(() => undefined);
        }

        const refreshed = await prisma.installation.findUnique({
          where: { id: inst.id },
          include: { toolCache: { select: { tools: true } } },
        });
        const toolCount = Array.isArray(refreshed?.toolCache?.tools) ? refreshed!.toolCache!.tools.length : 0;
        return json({
          ok: true,
          installation: {
            id: inst.id,
            slug: inst.slug,
            name: inst.name,
            transport: inst.transport,
            hasLogo: Boolean(inst.logoUrl),
            status: refreshed?.status ?? inst.status,
            lastError: refreshed?.lastError ?? null,
            toolCount,
            attachedToCurrentGrant: shouldAttach,
            panelUrl: `${env.appUrl}/installations/${inst.id}`,
          },
          ...(refreshed?.status === 'needs_auth'
            ? { actionRequired: `Conector usa OAuth. Conclua a autorização no navegador em ${env.appUrl}/installations/${inst.id}` }
            : {}),
        });
      }

      case 'manage_mcp': {
        const parsed = manageMcpInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const input = parsed.data;
        if (!input.installationId && !input.slug) return fail('Informe installationId ou slug.');
        const inst = input.installationId
          ? await prisma.installation.findFirst({ where: { id: input.installationId, userId: adminUserId }, include: { template: true } })
          : await prisma.installation.findFirst({ where: { slug: input.slug, userId: adminUserId }, include: { template: true } });
        if (!inst) return fail('Conector instalado não encontrado.');

        if (input.action === 'attach_grant') {
          await prisma.accessGrantInstallation.upsert({
            where: { grantId_installationId: { grantId: ctx.grantId, installationId: inst.id } },
            create: { grantId: ctx.grantId, installationId: inst.id },
            update: {},
          });
          return json({ ok: true, id: inst.id, slug: inst.slug, attachedToCurrentGrant: true });
        }
        if (input.action === 'detach_grant') {
          await prisma.accessGrantInstallation.deleteMany({ where: { grantId: ctx.grantId, installationId: inst.id } });
          return json({ ok: true, id: inst.id, slug: inst.slug, attachedToCurrentGrant: false });
        }
        if (input.action === 'delete') {
          await disconnectInstallation(inst);
          await prisma.installation.delete({ where: { id: inst.id } });
          return json({ ok: true, deletedId: inst.id, slug: inst.slug });
        }
        if (input.action === 'disable') {
          await prisma.installation.update({ where: { id: inst.id }, data: { status: 'disabled' } });
          await disconnectInstallation(inst);
          return json({ ok: true, id: inst.id, slug: inst.slug, status: 'disabled' });
        }
        if (input.action === 'enable' || input.action === 'refresh') {
          if (input.action === 'enable') await prisma.installation.update({ where: { id: inst.id }, data: { status: 'pending' } });
          await disconnectInstallation(inst);
          await refreshToolCache(inst.id);
          const updated = await prisma.installation.findUnique({ where: { id: inst.id }, include: { toolCache: { select: { tools: true } } } });
          return json({
            ok: true,
            id: inst.id,
            slug: inst.slug,
            status: updated?.status,
            lastError: updated?.lastError ?? null,
            toolCount: Array.isArray(updated?.toolCache?.tools) ? updated!.toolCache!.tools.length : 0,
          });
        }

        const updateData: Prisma.InstallationUpdateInput = {};
        if (input.name !== undefined) updateData.name = input.name;
        if (input.newSlug !== undefined && input.newSlug !== inst.slug) {
          if (!SLUG_RE.test(input.newSlug)) return fail('newSlug inválido.');
          const clash = await prisma.installation.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.newSlug } } });
          if (clash) return fail(`Slug "${input.newSlug}" já está em uso.`);
          updateData.slug = input.newSlug;
        }
        if (input.logoUrl !== undefined) {
          updateData.logoUrl = input.logoUrl === null ? null : await resolveConnectorLogoInput(input.logoUrl);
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
            if (Object.keys(errs).length) return fail(`Configuração inválida: ${Object.values(errs).join(', ')}`);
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
        return json({ ok: true, id: saved.id, slug: saved.slug, name: saved.name, hasLogo: Boolean(saved.logoUrl), reconnected: reconnect });
      }

      case 'import_api': {
        const parsed = importApiInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const input = parsed.data;
        if (!input.url && !input.document) return fail('Informe "url" ou "document" para importar a API.');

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
          if (err instanceof SpecImportError || err instanceof NetworkPolicyError) return fail(err.message);
          return fail(`Não foi possível analisar a especificação: ${err instanceof Error ? err.message : String(err)}`);
        }

        const existingEndpoints = await prisma.restEndpoint.findMany({ where: { userId: adminUserId }, select: { slug: true } });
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
          return json({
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
          });
        }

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
          return fail(`Nenhum endpoint compatível encontrado para importar (total detectado: ${preview.operations.length}, compatíveis: ${preview.summary.compatible}).`);
        }

        const rawBaseUrl = input.baseUrl?.trim() || preview.serviceSuggestion.baseUrl || preview.servers[0] || '';
        if (!rawBaseUrl) return fail('A especificação não informou URL base (servers). Passe o parâmetro "baseUrl".');
        const parsedBase = await assertPublicUrl(rawBaseUrl);
        const normalizedBaseUrl = parsedBase.toString().replace(/\/+$/, '');
        const verifiedOrigins = new Set<string>([parsedBase.origin]);

        let targetService: { id: string; slug: string; name: string };
        if (input.serviceId) {
          const found = await prisma.restService.findFirst({ where: { id: input.serviceId, userId: adminUserId }, select: { id: true, slug: true, name: true } });
          if (!found) return fail('serviceId não encontrado na sua conta.');
          targetService = found;
        } else {
          const desiredSlug = input.serviceSlug?.trim().toLowerCase() || preview.serviceSuggestion.slug;
          if (!SLUG_RE.test(desiredSlug)) {
            return fail(`Slug da API inválido ("${desiredSlug}"). Informe "serviceSlug" com 2–40 chars (a-z, 0-9, hífen).`);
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

        const seenHeaders = new Set<string>();
        const cleanHeaders: RestHeaderSecret[] = [];
        for (const h of input.sharedHeaders ?? []) {
          const name = h.name.trim();
          if (!name) continue;
          const lower = name.toLowerCase();
          if (seenHeaders.has(lower)) return fail(`Cabeçalho compartilhado duplicado: ${name}`);
          seenHeaders.add(lower);
          cleanHeaders.push({ name, value: h.value ?? '', secret: (h.secret ?? true) || SENSITIVE_HEADER_RE.test(name) });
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
            const parsedUrl = parsePublicUrl(probe);
            if (!verifiedOrigins.has(parsedUrl.origin)) {
              await assertPublicEndpointUrl(finalUrl);
              verifiedOrigins.add(parsedUrl.origin);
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
                failedItems.push({ slug: r.slug, method: r.method, path: r.url, reason: err instanceof Error ? err.message : 'Erro ao salvar endpoint.' });
              }
            }
          }
        }

        await ensureBuiltinTemplates().catch(() => undefined);
        await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);

        const restInst = await prisma.installation.findFirst({ where: { userId: adminUserId, transport: 'builtin' }, select: { id: true, slug: true } });
        return json({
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
                hint: 'O conector nativo "plugway-rest" ainda não está instalado. Use call_mcp_tool({ mcp: "plugway-admin", tool: "register_mcp", arguments: { source: "template", templateSlug: "plugway-rest" } }) para expor esses endpoints.',
              }
            : {}),
        });
      }

      case 'manage_api': {
        const parsed = manageApiInput.safeParse(rawArgs);
        if (!parsed.success) return fail(`Argumentos inválidos: ${formatZodError(parsed.error)}`);
        const input = parsed.data;

        if (input.action === 'list_apis') {
          const term = input.query?.trim().toLowerCase();
          const rows = await prisma.restService.findMany({
            where: { userId: adminUserId },
            include: { _count: { select: { endpoints: true } } },
            orderBy: { updatedAt: 'desc' },
          });
          const filtered = term ? rows.filter((s) => `${s.name} ${s.slug} ${s.baseUrl ?? ''}`.toLowerCase().includes(term)) : rows;
          return json({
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
          });
        }

        if (input.action === 'list_endpoints') {
          let resolvedServiceId = input.serviceId;
          if (!resolvedServiceId && input.serviceSlug) {
            const svc = await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.serviceSlug } }, select: { id: true } });
            if (!svc) return fail(`API "${input.serviceSlug}" não encontrada.`);
            resolvedServiceId = svc.id;
          }
          const term = input.query?.trim();
          const where: Prisma.RestEndpointWhereInput = {
            userId: adminUserId,
            ...(resolvedServiceId ? { serviceId: resolvedServiceId } : {}),
            ...(term
              ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { slug: { contains: term, mode: 'insensitive' } }, { url: { contains: term, mode: 'insensitive' } }] }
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
          return json({ total, count: items.length, endpoints: items });
        }

        if (input.action === 'create_api') {
          if (!input.name?.trim()) return fail('Informe "name" para criar a API.');
          const slug = input.slug?.trim().toLowerCase() || toPlugwaySlug(input.name, 'api');
          if (!SLUG_RE.test(slug)) return fail('Slug da API inválido.');
          const clash = await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug } } });
          if (clash) return fail(`Já existe uma API com slug "${slug}".`);
          const baseUrl = input.baseUrl ? (await assertPublicUrl(input.baseUrl)).toString().replace(/\/+$/, '') : null;
          const docsUrl = input.docsUrl ? (await assertPublicUrl(input.docsUrl)).toString() : null;
          const created = await prisma.restService.create({
            data: { userId: adminUserId, slug, name: input.name.trim(), description: input.description ?? '', baseUrl, docsUrl, sourceFormat: 'manual' },
            select: { id: true, slug: true, name: true, baseUrl: true },
          });
          return json({
            ok: true,
            api: created,
            serviceUrl: `${env.appUrl}/endpoints/services/${created.id}`,
            authConfigUrl: `${env.appUrl}/endpoints/services/${created.id}/auth`,
          });
        }

        if (input.action === 'delete_api') {
          if (!input.serviceId && !input.serviceSlug) return fail('Informe serviceId ou serviceSlug.');
          const svc = input.serviceId
            ? await prisma.restService.findFirst({ where: { id: input.serviceId, userId: adminUserId } })
            : await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.serviceSlug! } } });
          if (!svc) return fail('API não encontrada.');
          if (input.deleteEndpoints) {
            await prisma.$transaction([
              prisma.restEndpoint.deleteMany({ where: { userId: adminUserId, serviceId: svc.id } }),
              prisma.restService.delete({ where: { id: svc.id } }),
            ]);
          } else {
            await prisma.restService.delete({ where: { id: svc.id } });
          }
          await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);
          return json({ ok: true, deletedApiId: svc.id, slug: svc.slug, deletedEndpoints: Boolean(input.deleteEndpoints) });
        }

        if (input.action === 'delete_endpoint') {
          if (!input.endpointId && !input.slug) return fail('Informe endpointId ou slug.');
          const ep = input.endpointId
            ? await prisma.restEndpoint.findFirst({ where: { id: input.endpointId, userId: adminUserId } })
            : await prisma.restEndpoint.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.slug! } } });
          if (!ep) return fail('Endpoint não encontrado.');
          await prisma.restEndpoint.delete({ where: { id: ep.id } });
          await refreshUserBuiltinInstallations(adminUserId).catch(() => undefined);
          return json({ ok: true, deletedEndpointId: ep.id, slug: ep.slug });
        }

        // upsert_endpoint
        const existing = input.endpointId
          ? await prisma.restEndpoint.findFirst({ where: { id: input.endpointId, userId: adminUserId } })
          : input.slug
            ? await prisma.restEndpoint.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.slug } } })
            : null;

        let resolvedServiceId: string | null | undefined = undefined;
        if (input.serviceId) {
          const svc = await prisma.restService.findFirst({ where: { id: input.serviceId, userId: adminUserId }, select: { id: true } });
          if (!svc) return fail('serviceId não encontrado.');
          resolvedServiceId = svc.id;
        } else if (input.serviceSlug) {
          const svc = await prisma.restService.findUnique({ where: { userId_slug: { userId: adminUserId, slug: input.serviceSlug } }, select: { id: true } });
          if (!svc) return fail(`API "${input.serviceSlug}" não encontrada.`);
          resolvedServiceId = svc.id;
        }

        const finalUrl = input.url ?? existing?.url;
        if (!finalUrl) return fail('Informe "url" do endpoint.');
        assertNoHostPlaceholders(finalUrl);
        await assertPublicEndpointUrl(finalUrl);

        const cleanHeaders = input.headers
          ? encryptEndpointHeaders(
              input.headers
                .filter((h) => h.name.trim())
                .map((h) => ({ name: h.name.trim(), value: h.value ?? '', secret: (h.secret ?? true) || SENSITIVE_HEADER_RE.test(h.name.trim()) })),
            )
          : undefined;
        const normalizedParams = input.urlParams ? normalizeUrlParams(input.urlParams) : undefined;
        if (normalizedParams) {
          const hiddenError = hiddenQueryParamsError(normalizedParams);
          if (hiddenError) return fail(hiddenError);
          if (normalizedParams.some((p) => p.valueParts !== undefined || p.variableRef !== undefined || (p.hidden && /\{\{|\}\}/.test(p.defaultValue)))) {
            return fail('Queries padrão ocultas com {{variables.NOME}} ou {{secrets.NOME}} e Variables protegidas são configuradas pelo painel do Plugway.');
          }
        }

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
          return json({ ok: true, operation: 'updated', endpoint: updated, endpointUrl: `${env.appUrl}/endpoints/${updated.id}` });
        }

        if (!input.name?.trim()) return fail('Informe "name" para criar o endpoint.');
        const slug = input.slug?.trim().toLowerCase() || toPlugwaySlug(input.name, 'endpoint');
        if (!SLUG_RE.test(slug)) return fail('Slug do endpoint inválido.');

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
        return json({ ok: true, operation: 'created', endpoint: created, endpointUrl: `${env.appUrl}/endpoints/${created.id}` });
      }

      default:
        return fail(`Tool administrativa "${tool}" não existe em "${PLUGWAY_ADMIN_SLUG}". Use list_mcp_tools({ mcp: "${PLUGWAY_ADMIN_SLUG}" }).`);
    }
  } catch (err) {
    return fail(`Falha em ${PLUGWAY_ADMIN_SLUG}/${tool}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
