import { createHmac } from 'node:crypto';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { prisma } from './db';
import { decryptJson, encryptJson, randomToken, safeEqual } from './crypto';
import { env } from './env';

export const UPSTREAM_CALLBACK_PATH = '/api/oauth/upstream/callback';
export const UPSTREAM_CLIENT_METADATA_PATH = '/api/oauth/upstream/client-metadata.json';

const STATE_TTL_MS = 15 * 60_000;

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
  ) {}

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

  private async save(data: { tokens?: string | null; clientRegistration?: string | null; codeVerifier?: string | null; expiresAt?: Date | null }) {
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
    });
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = withProviderAuthorizationParams(url);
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
    if (scope === 'all') await this.save({ tokens: null, clientRegistration: null, codeVerifier: null });
    else if (scope === 'client') await this.save({ clientRegistration: null });
    else if (scope === 'tokens') await this.save({ tokens: null });
    else if (scope === 'verifier') await this.save({ codeVerifier: null });
  }
}
