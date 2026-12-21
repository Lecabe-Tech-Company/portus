import { discoverAuthorizationServerMetadata } from '@modelcontextprotocol/sdk/client/auth.js';
import { prisma, type Prisma } from './db';
import { type OAuthPin } from './upstream-oauth';
import { upstreamFetch } from './upstream-fetch';
import { logUpstreamError } from './upstream-errors';
import { AUTOMATIC_CONNECTORS } from './official-automatic-connectors';

/**
 * Conectores oficiais (OC-03, RN-OC-040 a 047).
 * O código é a fonte da verdade: definição, guias e issuer fixado ficam aqui; Client ID e Secret
 * vêm só de variáveis de ambiente (nunca do banco). Os guias ficam em TS (não em .md) para irem
 * junto do `dist` na imagem.
 */

type StaticProviderId = 'google' | 'github' | 'slack' | 'asana' | 'hubspot' | 'zoom' | 'box' | 'docusign' | 'meta-ads' | 'salesforce' | 'gitlab';
type AutomaticProviderId = keyof typeof AUTOMATIC_CONNECTORS;
export type OfficialProviderId = StaticProviderId | AutomaticProviderId;

export interface OfficialProvider {
  id: OfficialProviderId;
  name: string;
  /** Sufixo das variáveis: PLUGWAY_OAUTH_<ENV>_CLIENT_ID / _CLIENT_SECRET. */
  env: string | null;
  /** Issuer fixado. Os endpoints são descobertos a partir dele, nunca a partir do MCP (RN-OC-001). */
  issuer: string;
  requiresSecret: boolean;
}

export interface OfficialConnector {
  slug: string;
  name: string;
  provider: OfficialProviderId;
  category: string;
  description: string;
  url: string;
  scopes: string | null;
  authorizationParams?: Record<string, string>;
  setupGuide: string;
  usageGuide: string;
  videoUrl?: string | null;
}

export const OFFICIAL_PROVIDERS: Record<OfficialProviderId, OfficialProvider> = {
  ...Object.fromEntries(Object.entries(AUTOMATIC_CONNECTORS).map(([id, { name, issuer }]) => [id, {
    id, name, issuer, env: null, requiresSecret: false,
  }])) as Record<AutomaticProviderId, OfficialProvider>,
  google: { id: 'google', name: 'Google', env: 'GOOGLE', issuer: 'https://accounts.google.com', requiresSecret: true },
  github: { id: 'github', name: 'GitHub', env: 'GITHUB', issuer: 'https://github.com/login/oauth', requiresSecret: true },
  slack: { id: 'slack', name: 'Slack', env: 'SLACK', issuer: 'https://mcp.slack.com', requiresSecret: true },
  asana: { id: 'asana', name: 'Asana', env: 'ASANA', issuer: 'https://app.asana.com', requiresSecret: true },
  hubspot: { id: 'hubspot', name: 'HubSpot', env: 'HUBSPOT', issuer: 'https://mcp.hubspot.com', requiresSecret: true },
  zoom: { id: 'zoom', name: 'Zoom', env: 'ZOOM', issuer: 'https://zoom.us', requiresSecret: true },
  box: { id: 'box', name: 'Box', env: 'BOX', issuer: 'https://api.box.com', requiresSecret: true },
  docusign: { id: 'docusign', name: 'Docusign', env: 'DOCUSIGN', issuer: 'https://mcp.docusign.com', requiresSecret: true },
  'meta-ads': { id: 'meta-ads', name: 'Meta Ads', env: 'META_ADS', issuer: 'https://www.facebook.com/ads', requiresSecret: false },
  salesforce: { id: 'salesforce', name: 'Salesforce', env: 'SALESFORCE', issuer: 'https://login.salesforce.com', requiresSecret: true },
  gitlab: { id: 'gitlab', name: 'GitLab', env: 'GITLAB', issuer: 'https://gitlab.com', requiresSecret: true },
};

function connector(provider: StaticProviderId, name: string, category: string, url: string, description: string, scopes: string | null = null): OfficialConnector {
  return { slug: provider, provider, name, category, url, description, scopes,
    setupGuide: `Clique em **Autorizar**, entre na sua conta ${name} e confira as permissões pedidas. Sua organização pode exigir a aprovação de um administrador.`,
    usageGuide: description,
  };
}

const GOOGLE_PARAMS = { access_type: 'offline', prompt: 'consent' };

const googleSetup = (product: string) => `Este é um **conector oficial**: o Plugway já tem o app OAuth do Google. Você não precisa criar nada.

1. Clique em **Autorizar** e entre com a conta Google que tem o ${product}.
2. Confira as permissões pedidas e confirme.
3. Se o Google avisar que o app ainda não foi verificado, o Plugway está no processo de verificação: só continue se você confia nesta instalação do Plugway.

Contas Google Workspace podem exigir que o administrador da empresa libere o app.`;

const g = (slug: string, name: string, host: string, scopes: string, product: string, usage: string, category = 'Produtividade'): OfficialConnector => ({
  slug, name, provider: 'google', category,
  description: `${name} pelo servidor MCP oficial do Google, com o app OAuth do Plugway.`,
  url: `https://${host}/mcp/v1`, scopes, authorizationParams: GOOGLE_PARAMS,
  setupGuide: googleSetup(product), usageGuide: usage,
});

/** Primeiro lote (Q26). Drive, Gmail e Google Cloud ficam com "use seu próprio app" (Q16, Q27, Q28). */
export const OFFICIAL_CONNECTORS: OfficialConnector[] = [
  g('google-calendar', 'Google Calendar', 'calendarmcp.googleapis.com', 'https://www.googleapis.com/auth/calendar', 'Google Agenda',
    '- Listar agendas e eventos, ver horários livres e criar, mover ou cancelar eventos.\n- Exemplo: *"marque 30 min com a Ana amanhã à tarde"*.'),
  g('google-docs', 'Google Docs', 'docsmcp.googleapis.com', 'https://www.googleapis.com/auth/documents', 'Google Docs',
    '- Ler e editar documentos a partir do link ou do ID.\n- A busca de arquivos no Drive não está incluída (exige escopo restrito).'),
  g('google-sheets', 'Google Sheets', 'sheetsmcp.googleapis.com', 'https://www.googleapis.com/auth/spreadsheets', 'Google Planilhas',
    '- Ler e atualizar planilhas a partir do link ou do ID.\n- A busca de arquivos no Drive não está incluída (exige escopo restrito).'),
  g('google-slides', 'Google Slides', 'slidesmcp.googleapis.com', 'https://www.googleapis.com/auth/presentations https://www.googleapis.com/auth/drive.file', 'Google Apresentações',
    '- Ler e editar apresentações a partir do link ou do ID, e criar apresentações novas.'),
  g('google-tasks', 'Google Tasks', 'tasksmcp.googleapis.com', 'https://www.googleapis.com/auth/tasks', 'Google Tarefas',
    '- Listar, criar, concluir e reorganizar tarefas e listas de tarefas.'),
  g('google-contacts', 'Google Contacts', 'people.googleapis.com', 'https://www.googleapis.com/auth/contacts.readonly https://www.googleapis.com/auth/directory.readonly', 'Google Contatos',
    '- Buscar contatos e, em contas Workspace, pessoas do diretório da empresa (somente leitura).'),
  g('google-chat', 'Google Chat', 'chatmcp.googleapis.com', 'https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.memberships.readonly https://www.googleapis.com/auth/chat.messages', 'Google Chat',
    '- Listar espaços e membros, ler e enviar mensagens.\n- Disponível para contas Google Workspace.', 'Comunicação'),
  {
    slug: 'github', name: 'GitHub', provider: 'github', category: 'Desenvolvimento',
    description: 'Repositórios, issues, pull requests e Actions pelo servidor MCP remoto do GitHub, com o app OAuth do Plugway.',
    url: 'https://api.githubcopilot.com/mcp/', scopes: 'repo read:org read:user',
    setupGuide: 'Este é um **conector oficial**: o Plugway já tem o app OAuth do GitHub.\n\n1. Clique em **Autorizar** e entre na sua conta do GitHub.\n2. Para repositórios de uma organização, use **Grant** ao lado da organização na tela de autorização. Se ela restringe apps de terceiros, peça a um owner para aprovar o app do Plugway.',
    usageGuide: '- Ler código, abrir e comentar issues e pull requests, consultar execuções do GitHub Actions.\n- O acesso vale para os repositórios que a sua conta já vê.',
  },
  {
    slug: 'slack', name: 'Slack', provider: 'slack', category: 'Comunicação',
    description: 'Mensagens, canais e busca pelo servidor MCP oficial do Slack, com o app OAuth do Plugway.',
    url: 'https://mcp.slack.com/mcp', scopes: null,
    setupGuide: 'Este é um **conector oficial**: o Plugway já tem o app do Slack.\n\n1. Clique em **Autorizar** e escolha o workspace no canto superior direito da tela do Slack.\n2. Se o workspace exige aprovação de apps, um admin do Slack precisa aprovar o app do Plugway.',
    usageGuide: '- Buscar mensagens, ler canais e threads e enviar mensagens em nome da sua conta.\n- Respeita os canais a que você já tem acesso.',
  },
  connector('asana', 'Asana', 'Projetos', 'https://mcp.asana.com/v2/mcp', 'Consulte e gerencie projetos, tarefas e equipes no Asana.', 'default'),
  { ...connector('asana', 'Asana Command', 'Projetos', 'https://mcp.asana.com/v2/command/mcp', 'Consulte o trabalho no Asana com os recursos do Command.', 'default'),
    slug: 'asana-command', setupGuide: 'Clique em **Autorizar** e use uma conta com licença Asana Command no workspace liberado para o app OAuth.' },
  connector('hubspot', 'HubSpot', 'CRM', 'https://mcp.hubspot.com', 'Consulte registros e o modelo de dados do CRM na conta HubSpot autorizada.'),
  connector('zoom', 'Zoom', 'Comunicação', 'https://mcp.zoom.us/mcp/zoom/streamable', 'Busque reuniões e consulte seus registros no Zoom.', 'meeting:read:search meeting:read:assets'),
  connector('box', 'Box', 'Produtividade', 'https://mcp.box.com', 'Localize arquivos e pastas compartilhados com você no Box.'),
  connector('docusign', 'Docusign', 'Produtividade', 'https://mcp.docusign.com/mcp', 'Consulte envelopes e fluxos de documentos na conta Docusign autorizada.'),
  connector('meta-ads', 'Meta Ads', 'Marketing', 'https://mcp.facebook.com/ads', 'Consulte campanhas, contas de anúncio e métricas de desempenho da Meta.', 'ads_mcp_management ads_read'),
  connector('salesforce', 'Salesforce', 'CRM', 'https://api.salesforce.com/platform/mcp/v1/platform/sobject-all', 'Acesse objetos e registros da organização Salesforce que autorizou o agente.', 'mcp_api refresh_token'),
  connector('gitlab', 'GitLab.com', 'Desenvolvimento', 'https://gitlab.com/api/v4/mcp', 'Acesse projetos, issues e merge requests autorizados no GitLab.com.', 'mcp'),
  ...Object.entries(AUTOMATIC_CONNECTORS).map(([slug, { name, url, category, description }]): OfficialConnector => ({
    slug, name, provider: slug as AutomaticProviderId, category, url, description, scopes: null,
    setupGuide: `Clique em **Autorizar**, entre na sua conta ${name} e confira as permissões pedidas. O Plugway registra o cliente OAuth automaticamente.`,
    usageGuide: description,
  })),
];

const OFFICIAL_BY_SLUG = new Map(OFFICIAL_CONNECTORS.map((c) => [c.slug, c]));

export function officialConnector(slug: string | null | undefined) {
  return slug ? OFFICIAL_BY_SLUG.get(slug) : undefined;
}

/** Slugs reservados: template da comunidade não pode usá-los (RN-OC-044). */
export function isReservedOfficialSlug(slug: string) {
  return OFFICIAL_BY_SLUG.has(slug);
}

export function officialEnvNames(provider: OfficialProviderId) {
  const p = OFFICIAL_PROVIDERS[provider];
  return p.env ? { clientId: `PLUGWAY_OAUTH_${p.env}_CLIENT_ID`, clientSecret: `PLUGWAY_OAUTH_${p.env}_CLIENT_SECRET` } : null;
}

export function officialUsesAutomaticOAuth(slug: string | null | undefined) {
  const def = officialConnector(slug);
  return Boolean(def && !OFFICIAL_PROVIDERS[def.provider].env);
}

/** Credenciais do app oficial, lidas do ambiente a cada uso e mantidas só em memória (RN-OC-041). */
export function officialCredentials(provider: OfficialProviderId): { clientId: string; clientSecret: string | null } | null {
  const names = officialEnvNames(provider);
  if (!names) return null;
  const clientId = process.env[names.clientId]?.trim();
  const { requiresSecret } = OFFICIAL_PROVIDERS[provider];
  const clientSecret = requiresSecret ? process.env[names.clientSecret]?.trim() || null : null;
  if (!clientId) return null;
  if (requiresSecret && !clientSecret) return null;
  return { clientId, clientSecret };
}

type OfficialRow = { slug: string; official: boolean; oauthTokenEndpoint: string | null };

/** Oficial disponível neste ambiente: credenciais definidas e servidor de autorização fixado (RN-OC-046). */
export function officialAvailable(t: OfficialRow) {
  if (!t.official) return true;
  const def = officialConnector(t.slug);
  return Boolean(def && t.oauthTokenEndpoint && (officialUsesAutomaticOAuth(t.slug) || officialCredentials(def.provider)));
}

/** Endpoints a partir do issuer fixado (não do MCP). Exige que os metadados declarem o mesmo issuer. */
export async function pinFromIssuer(issuer: string, automatic = false): Promise<OAuthPin> {
  const metadata = await discoverAuthorizationServerMetadata(issuer, { fetchFn: upstreamFetch({ headersTimeoutMs: 10_000 }) });
  if (!metadata) throw new Error(`metadados OAuth ausentes em ${issuer}`);
  if (metadata.issuer.replace(/\/+$/, '') !== issuer.replace(/\/+$/, '')) throw new Error(`issuer divergente: ${metadata.issuer}`);
  if (automatic && (!metadata.code_challenge_methods_supported?.includes('S256') ||
    !metadata.token_endpoint_auth_methods_supported?.includes('none') ||
    (!metadata.client_id_metadata_document_supported && !metadata.registration_endpoint))) {
    throw new Error(`OAuth automático indisponível em ${issuer}`);
  }
  return { issuer: metadata.issuer, authorizationEndpoint: metadata.authorization_endpoint, tokenEndpoint: metadata.token_endpoint };
}

/** Parâmetros que um template pode acrescentar à URL de autorização (RN-OC-021). */
const AUTHORIZATION_PARAM_KEYS = new Set(['access_type', 'prompt', 'audience']);

export function sanitizeAuthorizationParams(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (AUTHORIZATION_PARAM_KEYS.has(k) && typeof v === 'string' && v.length <= 200) out[k] = v;
  }
  return out;
}

function consentKey(c: { url: string | null; oauthScopes: string | null; authorizationParams: unknown }) {
  // jsonb reordena chaves: compara os parâmetros em ordem fixa.
  const params = Object.entries(sanitizeAuthorizationParams(c.authorizationParams)).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([c.url, c.oauthScopes ?? null, params]);
}

export interface OfficialStatus {
  slug: string;
  name: string;
  provider: string;
  envVars: string[];
  automatic: boolean;
  credentials: boolean;
  pinned: boolean;
  available: boolean;
}

/**
 * Sincroniza os oficiais na inicialização da API (RN-OC-042 e 045). Idempotente.
 * - Cria o oficial na primeira vez, substituindo (supersedes) o template da comunidade com a mesma URL.
 * - Guias, nome e descrição: atualiza no lugar. URL, escopos ou parâmetros: nova versão.
 * - Fixa o servidor de autorização a partir do issuer do código. Falha de um não interrompe os demais.
 */
export async function syncOfficialConnectors(log: (msg: string) => void = console.warn) {
  const pins = new Map<OfficialProviderId, OAuthPin | null>();
  const providers = Object.values(OFFICIAL_PROVIDERS);
  for (let offset = 0; offset < providers.length; offset += 6) {
    await Promise.all(providers.slice(offset, offset + 6).map(async ({ id, issuer, env }) => {
      try {
        pins.set(id, await pinFromIssuer(issuer, !env));
      } catch (err) {
        pins.set(id, null);
        logUpstreamError(`metadados do issuer oficial ${id}`, err);
      }
    }));
  }
  for (const def of OFFICIAL_CONNECTORS) {
    try {
      await syncOne(def, pins.get(def.provider) ?? null, log);
    } catch (err) {
      log(`[official] falha ao sincronizar ${def.slug}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

async function syncOne(def: OfficialConnector, pin: OAuthPin | null, log: (msg: string) => void) {
  const data = {
    name: def.name,
    description: def.description,
    category: def.category,
    setupGuide: def.setupGuide,
    usageGuide: def.usageGuide,
    videoUrl: def.videoUrl ?? null,
    ...(pin ? { oauthIssuer: pin.issuer, oauthAuthorizationEndpoint: pin.authorizationEndpoint, oauthTokenEndpoint: pin.tokenEndpoint } : {}),
  } satisfies Prisma.TemplateUpdateInput;
  const consent = {
    url: def.url,
    oauthScopes: def.scopes,
    authorizationParams: (def.authorizationParams ?? null) as Prisma.InputJsonValue | null,
  };
  const create = (supersedesId: string | null) =>
    prisma.template.create({
      data: {
        ...data,
        ...consent,
        authorizationParams: consent.authorizationParams ?? undefined,
        slug: def.slug,
        transport: 'http',
        upstreamAuth: 'oauth',
        official: true,
        authorId: null,
        status: 'approved',
        visibility: 'public',
        reviewedAt: new Date(),
        supersedesId,
      },
    });

  const current = await prisma.template.findFirst({
    where: { official: true, slug: def.slug, supersededBy: { none: {} } },
    orderBy: { createdAt: 'desc' },
  });
  if (!current) {
    // Primeira vez: substitui o template da comunidade que aponta para o mesmo MCP (o mais usado).
    const replaced = await prisma.template.findFirst({
      where: { official: false, status: 'approved', url: def.url, supersededBy: { none: { status: 'approved' } } },
      orderBy: { installations: { _count: 'desc' } },
      select: { id: true, slug: true, logoUrl: true },
    });
    const created = await create(replaced?.id ?? null);
    // O logo vem do conector da comunidade que o oficial substitui.
    if (replaced?.logoUrl) await prisma.template.update({ where: { id: created.id }, data: { logoUrl: replaced.logoUrl } });
    log(`[official] criado ${def.slug}${replaced ? ` (substitui ${replaced.slug})` : ''}`);
    return;
  }
  if (consentKey(current) !== consentKey({ ...consent, authorizationParams: consent.authorizationParams })) {
    const created = await create(current.id);
    if (current.logoUrl) await prisma.template.update({ where: { id: created.id }, data: { logoUrl: current.logoUrl } });
    log(`[official] nova versão de ${def.slug} (URL, escopos ou parâmetros mudaram)`);
    return;
  }
  await prisma.template.update({ where: { id: current.id }, data });
}

/** Situação dos oficiais neste ambiente, para o painel admin. Só nomes de variáveis, nunca valores. */
export async function officialConnectorStatus(): Promise<OfficialStatus[]> {
  const rows = await prisma.template.findMany({
    where: { official: true, supersededBy: { none: {} } },
    select: { slug: true, official: true, oauthTokenEndpoint: true },
  });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  return OFFICIAL_CONNECTORS.map((def) => {
    const row = bySlug.get(def.slug);
    const names = officialEnvNames(def.provider);
    const automatic = !names;
    const credentials = automatic || Boolean(officialCredentials(def.provider));
    const pinned = Boolean(row?.oauthTokenEndpoint);
    return {
      slug: def.slug, name: def.name, provider: OFFICIAL_PROVIDERS[def.provider].name,
      envVars: names ? [names.clientId, ...(OFFICIAL_PROVIDERS[def.provider].requiresSecret ? [names.clientSecret] : [])] : [],
      automatic,
      credentials, pinned, available: Boolean(row) && credentials && pinned,
    };
  });
}
