import { createHmac } from 'node:crypto';
import { discoverOAuthServerInfo, selectClientAuthMethod, type OAuthClientProvider, type OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  AuthorizationServerMetadata,
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { prisma } from './db';
import { decryptJson, encryptJson, randomToken, safeEqual } from './crypto';
import { env } from './env';
import { OAuthPinError } from './upstream-errors';
import { upstreamFetch, type FetchLike } from './upstream-fetch';

export const UPSTREAM_CALLBACK_PATH = '/api/oauth/upstream/callback';
export const UPSTREAM_CLIENT_METADATA_PATH = '/api/oauth/upstream/client-metadata.json';

const STATE_TTL_MS = 15 * 60_000;
/** Trava de refresh: validade e espera máxima por ela (RN-OC-030). */
const REFRESH_LOCK_MS = 30_000;
const REFRESH_WAIT_MS = 10_000;

function normalizedOrigin(appUrl = env.appUrl) {
  return appUrl.replace(/\/+$/, '');
}

/**
 * URL pública do Client ID Metadata Document (CIMD / SEP-991 / MCP OAuth 2025-11-25).
 * Só é exposta quando APP_URL usa HTTPS (requisito da especificação e do SDK MCP).
 */
export function upstreamClientMetadataUrl(appUrl = env.appUrl): string | undefined {
  const origin = normalizedOrigin(appUrl);
  if (!origin.startsWith('https://')) return undefined;
  return `${origin}${UPSTREAM_CLIENT_METADATA_PATH}`;
}

/** Documento JSON servido em GET /api/oauth/upstream/client-metadata.json para servidores MCP com CIMD. */
export function upstreamClientMetadataDocument(appUrl = env.appUrl) {
  const origin = normalizedOrigin(appUrl);
  return {
    client_id: `${origin}${UPSTREAM_CLIENT_METADATA_PATH}`,
    client_name: 'Plugway',
    client_uri: origin,
    redirect_uris: [`${origin}${UPSTREAM_CALLBACK_PATH}`],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

/**
 * Google só devolve refresh_token com access_type=offline (e prompt=consent para reemitir).
 * Sem isso a conexão cai depois de ~1h.
 */
export function withProviderAuthorizationParams(url: URL): URL {
  if (/(^|\.)accounts\.google\.com$/i.test(url.hostname)) {
    if (!url.searchParams.has('access_type')) url.searchParams.set('access_type', 'offline');
    if (!url.searchParams.has('prompt')) url.searchParams.set('prompt', 'consent');
  }
  return url;
}

/**
 * Servidor de autorização fixado para um client estático (RN-OC-001).
 * Com client estático (do template ou do próprio usuário), o secret, o code e o verifier
 * só vão ao token endpoint fixado, e o usuário só é enviado ao authorization endpoint fixado.
 */
export type OAuthPin = {
  issuer: string | null;
  authorizationEndpoint: string | null;
  tokenEndpoint: string;
};

function endpointKey(raw: string) {
  const u = new URL(raw);
  return u.origin + u.pathname.replace(/\/+$/, '');
}

export function sameEndpoint(a: string, b: string) {
  try {
    return endpointKey(a) === endpointKey(b);
  } catch {
    return false;
  }
}

export function pinFromMetadata(authorizationServerUrl: string | URL, metadata: AuthorizationServerMetadata | undefined): OAuthPin {
  return {
    issuer: metadata?.issuer ?? null,
    authorizationEndpoint: metadata?.authorization_endpoint ?? new URL('/authorize', authorizationServerUrl).href,
    tokenEndpoint: metadata?.token_endpoint ?? new URL('/token', authorizationServerUrl).href,
  };
}

/** Descobre o servidor de autorização do MCP pelo transporte fixado por IP (para gravar o pin). */
export async function discoverOAuthPin(serverUrl: string, fetchFn: FetchLike = upstreamFetch({ headersTimeoutMs: 10_000 })): Promise<OAuthPin> {
  const info = await discoverOAuthServerInfo(serverUrl, { fetchFn });
  return pinFromMetadata(info.authorizationServerUrl, info.authorizationServerMetadata);
}

/** Confere o servidor de autorização descoberto contra o pin. Sem pin, não há o que conferir. */
export function assertPin(pin: OAuthPin, tokenUrl: URL, metadata: AuthorizationServerMetadata | undefined) {
  if (!sameEndpoint(tokenUrl.href, pin.tokenEndpoint)) throw new OAuthPinError();
  if (pin.issuer && metadata?.issuer && metadata.issuer !== pin.issuer) throw new OAuthPinError();
}

function stateMac(payload: string) {
  return createHmac('sha256', `${env.encryptionKey}:upstream-state`).update(payload).digest('base64url');
}

/**
 * state = installationId.userId.exp.nonce.mac — expira em 15 min e é amarrado ao dono.
 * O nonce também fica guardado junto do code verifier: cada state só vale para o fluxo que o gerou.
 */
export function signUpstreamState(installationId: string, userId: string, nonce: string) {
  const payload = `${installationId}.${userId}.${Date.now() + STATE_TTL_MS}.${nonce}`;
  return `${payload}.${stateMac(payload)}`;
}

export function verifyUpstreamState(state: string): { installationId: string; userId: string; nonce: string } | null {
  const parts = state.split('.');
  if (parts.length !== 5) return null;
  const [installationId, userId, exp, nonce, mac] = parts;
  if (!safeEqual(mac, stateMac(parts.slice(0, 4).join('.')))) return null;
  if (!(Number(exp) > Date.now())) return null;
  return { installationId, userId, nonce };
}

/**
 * OAuth upstream (SPEC §9.2): o Plugway é cliente OAuth do MCP remoto em nome do usuário.
 * Suporta client fixo (instalação/template), CIMD (Client ID Metadata Document) e DCR.
 * Tokens, registro de cliente e code verifier ficam cifrados em UpstreamOAuthToken.
 */
export class InstallationOAuthProvider implements OAuthClientProvider {
  /** Preenchido quando o SDK pede redirecionamento do usuário. */
  authorizationUrl?: URL;

  private nonce = randomToken(12);

  constructor(
    private readonly installationId: string,
    private readonly userId: string,
    /** Client fixo (já decifrado): da instalação ou do template. Sem ele, usa CIMD ou DCR. */
    private readonly staticClient?: { clientId: string; clientSecret?: string | null } | null,
    private readonly scope?: string,
    /** Pin do servidor de autorização para o client estático; `savePin` grava o pin aprendido (legado sem pin). */
    private pin: OAuthPin | null = null,
    private readonly savePin?: (pin: OAuthPin) => Promise<void>,
  ) {}

  /** Parâmetros extras da URL de autorização (RN-OC-021), aplicados sem sobrescrever os do SDK. */
  private authorizationParams: Record<string, string> = {};
  /** Oficial: o pin vem do código e nunca é aprendido no primeiro uso. */
  private pinRequired = false;

  configure(opts: { authorizationParams?: Record<string, string>; pinRequired?: boolean }) {
    if (opts.authorizationParams) this.authorizationParams = opts.authorizationParams;
    if (opts.pinRequired !== undefined) this.pinRequired = opts.pinRequired;
    return this;
  }

  /** O client é do template ou do usuário (tem secret compartilhado ou próprio): exige pin. */
  get usesStaticClient() {
    return Boolean(this.staticClient?.clientId);
  }

  get requiresFixedPin() {
    return this.pinRequired;
  }

  get oauthPin() {
    return this.pin;
  }

  /** Grava o pin (ex.: no início do fluxo, antes de enviar o usuário ao provedor). */
  async setPin(pin: OAuthPin) {
    this.pin = pin;
    await this.savePin?.(pin);
  }

  /** Valida a descoberta do SDK antes que ele registre um cliente ou inicie o consentimento. */
  saveDiscoveryState(info: OAuthDiscoveryState) {
    if (!this.pinRequired || this.usesStaticClient) return;
    const metadata = info.authorizationServerMetadata;
    if (!this.pin?.issuer || !this.pin.authorizationEndpoint || !metadata ||
      !sameEndpoint(this.pin.issuer, info.authorizationServerUrl) ||
      !sameEndpoint(this.pin.authorizationEndpoint, metadata.authorization_endpoint)) throw new OAuthPinError();
    assertPin(this.pin, new URL(metadata.token_endpoint), metadata);
    if (metadata.registration_endpoint && new URL(metadata.registration_endpoint).origin !== new URL(this.pin.tokenEndpoint).origin) {
      throw new OAuthPinError();
    }
  }

  get redirectUrl() {
    return normalizedOrigin() + UPSTREAM_CALLBACK_PATH;
  }

  /** URL do Client ID Metadata Document (CIMD); undefined em ambientes HTTP locais. */
  get clientMetadataUrl(): string | undefined {
    return upstreamClientMetadataUrl();
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Plugway',
      client_uri: normalizedOrigin(),
      redirect_uris: [this.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(this.scope ? { scope: this.scope } : {}),
    };
  }

  state() {
    return signUpstreamState(this.installationId, this.userId, this.nonce);
  }

  private async row() {
    return prisma.upstreamOAuthToken.findUnique({ where: { installationId: this.installationId } });
  }

  private async save(data: { tokens?: string | null; clientRegistration?: string | null; codeVerifier?: string | null; expiresAt?: Date | null; refreshLockUntil?: Date | null }) {
    await prisma.upstreamOAuthToken.upsert({
      where: { installationId: this.installationId },
      create: { installationId: this.installationId, ...data },
      update: data,
    });
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    if (this.staticClient?.clientId) {
      return {
        client_id: this.staticClient.clientId,
        ...(this.staticClient.clientSecret ? { client_secret: this.staticClient.clientSecret } : {}),
      };
    }
    const row = await this.row();
    const saved = decryptJson<OAuthClientInformationMixed | undefined>(row?.clientRegistration, undefined);
    // Se APP_URL mudou após um registro CIMD anterior, força re-leitura do metadata URL atual.
    if (saved?.client_id?.endsWith(UPSTREAM_CLIENT_METADATA_PATH) && saved.client_id !== this.clientMetadataUrl) {
      return undefined;
    }
    return saved;
  }

  async saveClientInformation(info: OAuthClientInformationMixed) {
    await this.save({ clientRegistration: encryptJson(info) });
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    const row = await this.row();
    return decryptJson<OAuthTokens | undefined>(row?.tokens, undefined);
  }

  async saveTokens(tokens: OAuthTokens) {
    await this.save({
      tokens: encryptJson(tokens),
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
      refreshLockUntil: null,
    });
    this.refreshing = undefined;
  }

  /** Refresh token que esta instância enviou; usado no compare-and-swap de invalidateCredentials. */
  private refreshing?: string;

  /**
   * RN-OC-030: um refresh por vez por instalação (api e mcp compartilham o banco).
   * Com a trava, relê o token: se outro processo já renovou, usa o refresh token novo
   * em vez de reenviar o antigo (que um provedor com rotação recusaria com invalid_grant).
   */
  private async serializeRefresh(params: URLSearchParams) {
    const deadline = Date.now() + REFRESH_WAIT_MS;
    for (;;) {
      const now = new Date();
      const got = await prisma.upstreamOAuthToken.updateMany({
        where: { installationId: this.installationId, OR: [{ refreshLockUntil: null }, { refreshLockUntil: { lt: now } }] },
        data: { refreshLockUntil: new Date(now.getTime() + REFRESH_LOCK_MS) },
      });
      // shortcut: após 10 s sem a trava, segue sem ela (comportamento antigo); trocar por fila se houver refresh lento > 10 s.
      if (got.count || Date.now() > deadline) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const latest = (await this.tokens())?.refresh_token;
    if (latest && latest !== params.get('refresh_token')) params.set('refresh_token', latest);
    this.refreshing = params.get('refresh_token') ?? undefined;
  }

  /** Apaga os tokens só se ainda forem os que falharam (outro processo pode ter salvo tokens novos). */
  /** true = apagou; false = outro processo já salvou tokens novos (a falha era da corrida). */
  async dropTokensIfUnchanged(): Promise<boolean> {
    const row = await this.row();
    const current = decryptJson<OAuthTokens | undefined>(row?.tokens, undefined)?.refresh_token;
    const unchanged = !this.refreshing || current === this.refreshing;
    await this.save(unchanged ? { tokens: null, expiresAt: null, refreshLockUntil: null } : { refreshLockUntil: null });
    this.refreshing = undefined;
    return unchanged;
  }

  redirectToAuthorization(url: URL) {
    // Não envia o usuário a um authorization endpoint diferente do fixado (RN-OC-001).
    if ((this.usesStaticClient || this.pinRequired) && this.pin?.authorizationEndpoint && !sameEndpoint(url.href, this.pin.authorizationEndpoint)) {
      throw new OAuthPinError();
    }
    if (this.pinRequired && !this.pin) throw new OAuthPinError('Servidor de autorização do conector oficial não fixado');
    for (const [k, v] of Object.entries(this.authorizationParams)) {
      if (!url.searchParams.has(k)) url.searchParams.set(k, v);
    }
    this.authorizationUrl = withProviderAuthorizationParams(url);
  }

  /**
   * Chamado pelo SDK antes de cada requisição ao token endpoint (code e refresh).
   * Confere o pin antes de colocar o secret na requisição; com divergência, nada é enviado.
   */
  // Propriedade (não método): o SDK repassa `provider.addClientAuthentication` sem o `this`.
  addClientAuthentication = (headers: Headers, params: URLSearchParams, url: string | URL, metadata?: AuthorizationServerMetadata) =>
    this.authenticateClient(headers, params, url, metadata);

  private async authenticateClient(headers: Headers, params: URLSearchParams, url: string | URL, metadata?: AuthorizationServerMetadata) {
    const tokenUrl = new URL(String(url));
    if (params.get('grant_type') === 'refresh_token') await this.serializeRefresh(params);
    if (this.usesStaticClient || this.pinRequired) {
      if (this.pin) assertPin(this.pin, tokenUrl, metadata);
      else if (this.pinRequired) throw new OAuthPinError('Servidor de autorização do conector oficial não fixado');
      else {
        // Legado sem pin: fixa no primeiro uso e registra.
        const learned = pinFromMetadata(tokenUrl.origin, metadata);
        learned.tokenEndpoint = tokenUrl.href;
        console.warn(`[oauth] pin aprendido no primeiro uso para a instalação ${this.installationId}: ${learned.issuer ?? tokenUrl.origin}`);
        await this.setPin(learned);
      }
    }
    const info = await this.clientInformation();
    if (!info) throw new Error('client OAuth ausente');
    const method = selectClientAuthMethod(info, metadata?.token_endpoint_auth_methods_supported ?? []);
    const secret = 'client_secret' in info ? info.client_secret : undefined;
    if (method === 'client_secret_basic') {
      if (!secret) throw new Error('client_secret_basic exige client_secret');
      // Mesmo formato do SDK (sem form-encoding), para não mudar o comportamento com provedores existentes.
      headers.set('Authorization', `Basic ${Buffer.from(`${info.client_id}:${secret}`).toString('base64')}`);
    } else if (method === 'client_secret_post') {
      params.set('client_id', info.client_id);
      if (secret) params.set('client_secret', secret);
    } else if (method === 'none') {
      params.set('client_id', info.client_id);
    } else {
      throw new Error(`método de autenticação de client não suportado: ${method}`);
    }
  }

  async saveCodeVerifier(verifier: string) {
    await this.save({ codeVerifier: encryptJson({ verifier, nonce: this.nonce }) });
  }

  async codeVerifier(): Promise<string> {
    const row = await this.row();
    const v = decryptJson<{ verifier: string; nonce: string } | undefined>(row?.codeVerifier, undefined);
    if (!v) throw new Error('code verifier ausente');
    return v.verifier;
  }

  /** Confere se o state do callback é o do último fluxo iniciado; consome o verifier depois. */
  async assertNonce(nonce: string) {
    const row = await this.row();
    const v = decryptJson<{ verifier: string; nonce: string } | undefined>(row?.codeVerifier, undefined);
    if (!v || !safeEqual(v.nonce, nonce)) throw new Error('fluxo OAuth expirado; conecte novamente');
  }

  /** Desconecta: apaga tokens e verifier (mantém o registro DCR para reaproveitar). */
  async disconnect() {
    await this.save({ tokens: null, codeVerifier: null, expiresAt: null });
  }

  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'all') await this.save({ tokens: null, clientRegistration: null, codeVerifier: null, expiresAt: null, refreshLockUntil: null });
    else if (scope === 'client') await this.save({ clientRegistration: null });
    else if (scope === 'tokens') await this.dropTokensIfUnchanged();
    else if (scope === 'verifier') await this.save({ codeVerifier: null });
  }
}
