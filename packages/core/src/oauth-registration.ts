import { discoverOAuthServerInfo } from '@modelcontextprotocol/sdk/client/auth.js';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import { upstreamFetch } from './upstream-fetch';
import { upstreamClientMetadataUrl } from './upstream-oauth';

/**
 * Como o Plugway consegue um client OAuth no servidor de autorização de um MCP remoto:
 * - cimd: Client ID Metadata Document (automático, exige APP_URL em HTTPS);
 * - dcr: registro dinâmico (automático);
 * - manual: o provedor exige um app OAuth cadastrado à mão (Client ID / Secret) — ex.: Google, GitHub;
 * - unknown: não foi possível descobrir (servidor fora do ar, sem metadata etc.).
 */
export type OAuthRegistrationMode = 'cimd' | 'dcr' | 'manual' | 'unknown';

export type OAuthProviderGuide = {
  id: string;
  name: string;
  /** Onde o usuário cria o app OAuth. */
  consoleUrl: string;
  /** Passo a passo em pt-BR (a URL de callback é mostrada à parte pela interface). */
  steps: string[];
  /** O provedor exige client secret (apps "web"/confidenciais). */
  requiresSecret: boolean;
};

export type OAuthRegistrationProbe = {
  mode: OAuthRegistrationMode;
  issuer: string | null;
  authorizationServerUrl: string | null;
  scopesSupported: string[];
  guide: OAuthProviderGuide | null;
  error?: string;
};

type AsMetadata = {
  issuer?: string;
  registration_endpoint?: string;
  client_id_metadata_document_supported?: boolean;
  scopes_supported?: string[];
};

/** Decide o modo de registro a partir da metadata do servidor de autorização. */
export function classifyOAuthRegistration(metadata: AsMetadata | undefined, cimdAvailable: boolean): OAuthRegistrationMode {
  if (!metadata) return 'unknown';
  if (metadata.client_id_metadata_document_supported === true && cimdAvailable) return 'cimd';
  if (metadata.registration_endpoint) return 'dcr';
  return 'manual';
}

const GUIDES: { match: RegExp; guide: OAuthProviderGuide }[] = [
  {
    match: /(^|\.)(accounts\.google\.com|googleapis\.com)$/i,
    guide: {
      id: 'google',
      name: 'Google',
      consoleUrl: 'https://console.cloud.google.com/apis/credentials',
      requiresSecret: true,
      steps: [
        'No Google Cloud Console, crie (ou escolha) um projeto e configure a "Tela de consentimento OAuth" (tipo Externo). Enquanto o app estiver em teste, adicione o seu e-mail em "Usuários de teste".',
        'Em "APIs e serviços → Biblioteca", ative a API do produto que você vai conectar (ex.: Google Calendar API).',
        'Em "Credenciais → Criar credenciais → ID do cliente OAuth", escolha o tipo "Aplicativo da Web".',
        'Em "URIs de redirecionamento autorizados", cole a URL de callback do Plugway mostrada abaixo e salve.',
        'Copie o Client ID e a Chave secreta do cliente (Client Secret) e cole nos campos abaixo.',
      ],
    },
  },
  {
    match: /(^|\.)github\.com$/i,
    guide: {
      id: 'github',
      name: 'GitHub',
      consoleUrl: 'https://github.com/settings/applications/new',
      requiresSecret: true,
      steps: [
        'Em GitHub → Settings → Developer settings → OAuth Apps, clique em "New OAuth App".',
        'Em "Authorization callback URL", cole a URL de callback do Plugway mostrada abaixo.',
        'Depois de criar, copie o Client ID e gere um Client Secret. Cole os dois nos campos abaixo.',
      ],
    },
  },
  {
    match: /(^|\.)(login\.microsoftonline\.com|login\.microsoft\.com)$/i,
    guide: {
      id: 'microsoft',
      name: 'Microsoft Entra ID',
      consoleUrl: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
      requiresSecret: false,
      steps: [
        'No portal do Azure, abra "Registros de aplicativo" e clique em "Novo registro".',
        'Em "URI de redirecionamento", escolha a plataforma "Web" e cole a URL de callback do Plugway mostrada abaixo.',
        'Copie o "ID do aplicativo (cliente)". Se criar um segredo em "Certificados e segredos", cole também o valor dele.',
      ],
    },
  },
  {
    match: /(^|\.)slack\.com$/i,
    guide: {
      id: 'slack',
      name: 'Slack',
      consoleUrl: 'https://api.slack.com/apps',
      requiresSecret: true,
      steps: [
        'Em api.slack.com/apps, clique em "Create New App" → "From scratch".',
        'Em "OAuth & Permissions → Redirect URLs", adicione a URL de callback do Plugway mostrada abaixo.',
        'Em "Basic Information → App Credentials", copie o Client ID e o Client Secret e cole abaixo.',
      ],
    },
  },
  {
    match: /(^|\.)auth\.atlassian\.com$/i,
    guide: {
      id: 'atlassian',
      name: 'Atlassian',
      consoleUrl: 'https://developer.atlassian.com/console/myapps/',
      requiresSecret: true,
      steps: [
        'No Atlassian Developer Console, crie um app "OAuth 2.0 integration".',
        'Em "Authorization → Callback URL", cole a URL de callback do Plugway mostrada abaixo.',
        'Em "Settings", copie o Client ID e o Secret e cole abaixo.',
      ],
    },
  },
];

/** Guia de cadastro do app OAuth conforme o provedor (pelo issuer / servidor de autorização). */
export function oauthProviderGuide(...urls: (string | null | undefined)[]): OAuthProviderGuide | null {
  for (const raw of urls) {
    if (!raw) continue;
    let host: string;
    try {
      host = new URL(raw).hostname;
    } catch {
      continue;
    }
    const hit = GUIDES.find((g) => g.match.test(host));
    if (hit) return hit.guide;
  }
  return null;
}

/** fetch fixado por IP (RN-OC-002) com prazo curto para a descoberta. */
const publicFetch: FetchLike = (input, init) =>
  upstreamFetch({ headersTimeoutMs: 6_000 })(input instanceof URL ? input : String(input), { ...init, signal: AbortSignal.timeout(6_000) });

const cache = new Map<string, { at: number; value: OAuthRegistrationProbe }>();
const OK_TTL_MS = 10 * 60_000;
const UNKNOWN_TTL_MS = 60_000;

/**
 * Descobre (RFC 9728 + RFC 8414) se o servidor OAuth do MCP aceita CIMD/DCR ou exige app manual.
 * Nunca lança: em falha devolve mode 'unknown'.
 */
export async function probeOAuthRegistration(
  serverUrl: string,
  opts: { fetchFn?: FetchLike; cimdUrl?: string | null; noCache?: boolean } = {},
): Promise<OAuthRegistrationProbe> {
  const cimdUrl = opts.cimdUrl === undefined ? upstreamClientMetadataUrl() : opts.cimdUrl;
  const key = `${serverUrl}|${cimdUrl ? 'cimd' : 'nocimd'}`;
  const useCache = !opts.noCache && !opts.fetchFn;
  if (useCache) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < (hit.value.mode === 'unknown' ? UNKNOWN_TTL_MS : OK_TTL_MS)) return hit.value;
  }

  let value: OAuthRegistrationProbe;
  try {
    const info = await discoverOAuthServerInfo(serverUrl, { fetchFn: opts.fetchFn ?? publicFetch });
    const metadata = info.authorizationServerMetadata as AsMetadata | undefined;
    value = {
      mode: classifyOAuthRegistration(metadata, Boolean(cimdUrl)),
      issuer: metadata?.issuer ?? null,
      authorizationServerUrl: String(info.authorizationServerUrl),
      scopesSupported: info.resourceMetadata?.scopes_supported ?? metadata?.scopes_supported ?? [],
      guide: oauthProviderGuide(metadata?.issuer, String(info.authorizationServerUrl)),
    };
  } catch (err) {
    value = {
      mode: 'unknown',
      issuer: null,
      authorizationServerUrl: null,
      scopesSupported: [],
      guide: oauthProviderGuide(serverUrl),
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (useCache) cache.set(key, { at: Date.now(), value });
  return value;
}
