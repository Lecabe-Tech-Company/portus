import type { Response } from 'express';
import type { Redis } from 'ioredis';
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  OAUTH_ACCESS_TTL_SEC,
  OAUTH_REFRESH_TTL_SEC,
  OAUTH_REQUEST_TTL_SEC,
  Prisma,
  env,
  newAccessToken,
  oauthCodeKey,
  oauthRequestKey,
  prisma,
  randomToken,
  sha256,
  type IssuedCode,
  type PendingAuthorization,
} from '@plugway/core';

/** client_id usado no AuthInfo de tokens manuais (plw_...). */
export const MANUAL_CLIENT_ID = 'plugway-token';

class PrismaClientsStore implements OAuthRegisteredClientsStore {
  async getClient(clientId: string) {
    const row = await prisma.oAuthClient.findUnique({ where: { clientId } });
    return (row?.metadata as OAuthClientInformationFull | undefined) ?? undefined;
  }

  /** DCR (RFC 7591). Só aceita redirect https ou loopback (clientes nativos). */
  async registerClient(client: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>) {
    for (const uri of client.redirect_uris) {
      const u = new URL(uri);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
      // https, http só em loopback, ou esquema próprio de app nativo (cursor://, vscode://...).
      if (['javascript:', 'data:', 'file:', 'vbscript:'].includes(u.protocol)) throw new Error(`redirect_uri não permitido: ${uri}`);
      if (u.protocol === 'http:' && !loopback) throw new Error(`redirect_uri http só em loopback: ${uri}`);
    }
    const full: OAuthClientInformationFull = {
      ...client,
      client_id: `plwc_${randomToken(16)}`,
      client_id_issued_at: Math.floor(Date.now() / 1000),
    };
    await prisma.oAuthClient.create({ data: { clientId: full.client_id, metadata: full as unknown as Prisma.InputJsonValue } });
    return full;
  }
}

export class PlugwayOAuthProvider implements OAuthServerProvider {
  readonly clientsStore = new PrismaClientsStore();

  constructor(private readonly redis: Redis) {}

  /** Guarda o pedido e manda o usuário para a tela de consentimento do web. */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    const id = randomToken(18);
    const pending: PendingAuthorization = {
      clientId: client.client_id,
      clientName: client.client_name ?? null,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      state: params.state,
      scopes: params.scopes ?? [],
      resource: params.resource?.toString(),
    };
    await this.redis.set(oauthRequestKey(id), JSON.stringify(pending), 'EX', OAUTH_REQUEST_TTL_SEC);
    res.redirect(`${env.appUrl}/oauth/consent?req=${encodeURIComponent(id)}`);
  }

  private async code(client: OAuthClientInformationFull, code: string): Promise<IssuedCode> {
    const raw = await this.redis.get(oauthCodeKey(code));
    if (!raw) throw new InvalidGrantError('code inválido ou expirado');
    const issued = JSON.parse(raw) as IssuedCode;
    if (issued.clientId !== client.client_id) throw new InvalidGrantError('code de outro cliente');
    return issued;
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string) {
    return (await this.code(client, authorizationCode)).codeChallenge;
  }

  private tokens(access: string, refresh: string, scopes: string[]): OAuthTokens {
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: OAUTH_ACCESS_TTL_SEC,
      refresh_token: refresh,
      ...(scopes.length ? { scope: scopes.join(' ') } : {}),
    };
  }

  /** Cada autorização vira uma credencial do tipo oauth, visível e revogável na tela Credenciais. */
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
  ): Promise<OAuthTokens> {
    const issued = await this.code(client, authorizationCode);
    if (redirectUri && redirectUri !== issued.redirectUri) throw new InvalidGrantError('redirect_uri diferente');
    // Uso único: se outro request já consumiu, falha.
    if ((await this.redis.del(oauthCodeKey(authorizationCode))) !== 1) throw new InvalidGrantError('code já usado');

    const access = newAccessToken('oauth');
    const refresh = newAccessToken('refresh');
    const scopes =
      issued.installationScopes ??
      issued.installationIds.map((installationId) => ({
        installationId,
        allowedTools: null as string[] | null,
        allowedEndpoints: null as string[] | null,
      }));
    await prisma.accessGrant.create({
      data: {
        userId: issued.userId,
        type: 'oauth',
        name: issued.grantName,
        tokenPrefix: access.display,
        tokenHash: access.hash,
        refreshTokenHash: refresh.hash,
        accessExpiresAt: new Date(Date.now() + OAUTH_ACCESS_TTL_SEC * 1000),
        expiresAt: new Date(Date.now() + OAUTH_REFRESH_TTL_SEC * 1000),
        oauthClientId: client.client_id,
        allowAdminTools: Boolean(issued.allowAdminTools),
        skills: { create: (issued.skillIds ?? []).map((skillId) => ({ skillId })) },
        installations: {
          create: scopes.map((s) => ({
            installationId: s.installationId,
            allowedTools: s.allowedTools == null ? Prisma.DbNull : s.allowedTools,
            allowedEndpoints: s.allowedEndpoints == null ? Prisma.DbNull : s.allowedEndpoints,
          })),
        },
      },
    });
    return this.tokens(access.token, refresh.token, issued.scopes);
  }

  /** Rotação: cada refresh gera um par novo e invalida o anterior. */
  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, scopes?: string[]): Promise<OAuthTokens> {
    const grant = await prisma.accessGrant.findUnique({ where: { refreshTokenHash: sha256(refreshToken) }, include: { user: true } });
    if (!grant || grant.oauthClientId !== client.client_id || grant.revokedAt || grant.user.suspendedAt) {
      throw new InvalidGrantError('refresh token inválido');
    }
    if (grant.expiresAt && grant.expiresAt < new Date()) throw new InvalidGrantError('refresh token expirado');
    const access = newAccessToken('oauth');
    const refresh = newAccessToken('refresh');
    const rotated = await prisma.accessGrant.updateMany({
      where: { id: grant.id, refreshTokenHash: grant.refreshTokenHash, revokedAt: null, user: { suspendedAt: null }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      data: {
        tokenHash: access.hash,
        tokenPrefix: access.display,
        refreshTokenHash: refresh.hash,
        accessExpiresAt: new Date(Date.now() + OAUTH_ACCESS_TTL_SEC * 1000),
        expiresAt: new Date(Date.now() + OAUTH_REFRESH_TTL_SEC * 1000),
      },
    });
    if (rotated.count !== 1) throw new InvalidGrantError('refresh token inválido');
    return this.tokens(access.token, refresh.token, scopes ?? []);
  }

  /** Aceita tokens manuais (plw_) e OAuth (plw_oa_). */
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const grant = await prisma.accessGrant.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    const now = new Date();
    if (!grant || grant.revokedAt || grant.user.suspendedAt) throw new InvalidTokenError('token inválido ou revogado');
    if (grant.expiresAt && grant.expiresAt < now) throw new InvalidTokenError('token expirado');
    if (grant.type === 'oauth' && (!grant.accessExpiresAt || grant.accessExpiresAt < now)) throw new InvalidTokenError('token expirado');
    if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() > 60_000) {
      void prisma.accessGrant.update({ where: { id: grant.id }, data: { lastUsedAt: now } }).catch(() => undefined);
    }
    const expiresAt = grant.type === 'oauth' ? grant.accessExpiresAt : grant.expiresAt;
    return {
      token,
      clientId: grant.oauthClientId ?? MANUAL_CLIENT_ID,
      scopes: [],
      // Token manual sem expiração: o SDK exige expiresAt numérico; usa um horizonte longo.
      expiresAt: Math.floor((expiresAt ?? new Date(Date.now() + 365 * 86400_000)).getTime() / 1000),
      extra: {
        grantId: grant.id,
        userId: grant.userId,
        role: grant.user.role,
        allowAdminTools: grant.user.role === 'admin' && grant.allowAdminTools,
      },
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
    const hash = sha256(request.token);
    await prisma.accessGrant.updateMany({
      where: { oauthClientId: client.client_id, revokedAt: null, OR: [{ tokenHash: hash }, { refreshTokenHash: hash }] },
      data: { revokedAt: new Date() },
    });
  }
}
