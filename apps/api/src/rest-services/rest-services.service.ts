import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  SLUG_RE,
  RestServiceAuthError,
  assertPublicUrl,
  completeServiceOAuthCallback,
  decryptServiceAuthConfig,
  decryptEndpointHeaders,
  encryptEndpointHeaders,
  encryptServiceAuthConfig,
  maskRestServiceAuth,
  prisma,
  refreshServiceAuthToken,
  refreshUserBuiltinInstallations,
  startServiceOAuthAuthorization,
  type AuthorizationCodeAuthConfig,
  type BearerTokenAuthConfig,
  type ClientCredentialsAuthConfig,
  type CustomTokenAuthConfig,
  type HttpMethod,
  type RestService,
  type RestServiceAuthConfig,
  type RestServiceAuthType,
  type User,
} from '@plugway/core';

export interface CreateRestServiceInput {
  slug: string;
  name: string;
  description: string;
  baseUrl?: string | null;
  docsUrl?: string | null;
  sourceFormat?: string | null;
}

export interface UpdateRestServiceInput {
  slug?: string;
  name?: string;
  description?: string;
  baseUrl?: string | null;
  docsUrl?: string | null;
}

export type UpdateRestServiceAuthInput =
  | { type: 'none' }
  | {
      type: 'bearer_token';
      token?: string;
      headerName?: string;
      tokenPrefix?: string;
    }
  | {
      type: 'oauth2_client_credentials';
      tokenUrl: string;
      clientId: string;
      clientSecret?: string;
      clearClientSecret?: boolean;
      scope?: string;
      audience?: string;
      clientAuthMethod?: 'body' | 'basic';
      extraParams?: Record<string, string>;
      tokenPath?: string;
      expiresInPath?: string;
      fallbackTtlSec?: number;
      headerName?: string;
      tokenPrefix?: string;
      refreshMarginSec?: number;
      retryOn401?: boolean;
      retryOn403?: boolean;
    }
  | {
      type: 'oauth2_authorization_code';
      authorizationUrl: string;
      tokenUrl: string;
      clientId: string;
      clientSecret?: string;
      clearClientSecret?: boolean;
      scopes?: string;
      usePkce?: boolean;
      clientAuthMethod?: 'body' | 'basic';
      extraAuthParams?: Record<string, string>;
      tokenPath?: string;
      refreshTokenPath?: string;
      expiresInPath?: string;
      fallbackTtlSec?: number;
      headerName?: string;
      tokenPrefix?: string;
      refreshMarginSec?: number;
      retryOn401?: boolean;
      retryOn403?: boolean;
    }
  | {
      type: 'custom_token';
      source: 'endpoint' | 'direct';
      authEndpointId?: string | null;
      requestBody?: string;
      keepRequestBody?: boolean;
      tokenUrl?: string;
      method?: HttpMethod;
      headers?: { name: string; value?: string; secret?: boolean }[];
      bodyFormat?: 'json' | 'form' | 'none';
      body?: string;
      keepBody?: boolean;
      tokenPath: string;
      expiresInPath?: string;
      expiresAtPath?: string;
      fallbackTtlSec?: number;
      headerName?: string;
      tokenPrefix?: string;
      refreshMarginSec?: number;
      retryOn401?: boolean;
      retryOn403?: boolean;
    };

type ServiceWithCounts = RestService & {
  endpoints?: { enabled: boolean }[];
  definition?: { headerFields: unknown } | null;
};

const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,100}$/;

@Injectable()
export class RestServicesService {
  private async owned(user: User, id: string): Promise<ServiceWithCounts> {
    const svc = await prisma.restService.findFirst({
      where: { id, userId: user.id },
      include: { endpoints: { select: { enabled: true } }, definition: { select: { headerFields: true } } },
    });
    if (!svc) throw new NotFoundException('Serviço não encontrado');
    return svc;
  }

  private assertSlug(slug: string) {
    if (!SLUG_RE.test(slug)) {
      throw new BadRequestException({
        message: 'Slug inválido',
        fields: { slug: 'Use 2–40 letras minúsculas, números ou hífen' },
      });
    }
  }

  private async normalizeOptionalUrl(field: string, raw: string | null | undefined): Promise<string | null> {
    if (raw === undefined || raw === null) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = await assertPublicUrl(trimmed);
      return parsed.toString().replace(/\/+$/, '');
    } catch (err) {
      throw new BadRequestException({
        message: 'URL inválida',
        fields: { [field]: (err as Error).message },
      });
    }
  }

  private async assertRequiredUrl(field: string, raw: string | undefined): Promise<string> {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) {
      throw new BadRequestException({ message: 'URL obrigatória', fields: { [field]: 'Informe uma URL válida' } });
    }
    try {
      const parsed = await assertPublicUrl(trimmed);
      return parsed.toString();
    } catch (err) {
      throw new BadRequestException({
        message: 'URL inválida',
        fields: { [field]: (err as Error).message },
      });
    }
  }

  private sanitizeHeaderName(raw?: string): string {
    const name = (raw ?? 'Authorization').trim() || 'Authorization';
    if (!HEADER_NAME_RE.test(name)) {
      throw new BadRequestException({ message: 'Nome de cabeçalho inválido', fields: { headerName: 'Use apenas letras, números e hífen' } });
    }
    return name;
  }

  private sanitizeExtraMap(raw?: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    if (!raw || typeof raw !== 'object') return out;
    let count = 0;
    for (const [k, v] of Object.entries(raw)) {
      const key = k.trim();
      if (!key || typeof v !== 'string') continue;
      if (++count > 20) break;
      out[key.slice(0, 80)] = v.slice(0, 500);
    }
    return out;
  }

  private serialize(svc: ServiceWithCounts) {
    const endpoints = svc.endpoints ?? [];
    return {
      id: svc.id,
      slug: svc.slug,
      name: svc.name,
      description: svc.description,
      baseUrl: svc.baseUrl,
      docsUrl: svc.docsUrl,
      sourceFormat: svc.sourceFormat,
      definitionId: svc.definitionId,
      endpointCount: endpoints.length,
      activeEndpointCount: endpoints.filter((e) => e.enabled).length,
      auth: maskRestServiceAuth(svc),
      createdAt: svc.createdAt,
      updatedAt: svc.updatedAt,
    };
  }

  async list(user: User) {
    const rows = await prisma.restService.findMany({
      where: { userId: user.id },
      include: { endpoints: { select: { enabled: true } } },
      orderBy: [{ name: 'asc' }, { slug: 'asc' }],
    });
    return rows.map((r) => this.serialize(r));
  }

  async get(user: User, id: string) {
    const svc = await this.owned(user, id);
    const saved = svc.instanceHeaders ? decryptEndpointHeaders(svc.instanceHeaders) : [];
    const suggested = (svc.definition?.headerFields ?? []) as { name: string; prefix?: string }[];
    return {
      ...this.serialize(svc),
      headerFields: suggested,
      instanceHeaders: saved.map(({ name, value }) => ({ name, valueSet: Boolean(value) })),
    };
  }

  async updateInstanceHeaders(user: User, id: string, input: { name: string; value?: string }[]) {
    const svc = await this.owned(user, id);
    if (!svc.definitionId || !svc.baseUrl) throw new BadRequestException('Configure os cabeçalhos em uma instância de API.');
    if (input.length && new URL(svc.baseUrl).protocol !== 'https:') {
      throw new BadRequestException('A instância precisa usar HTTPS para enviar segredos.');
    }
    const previous = new Map((svc.instanceHeaders ? decryptEndpointHeaders(svc.instanceHeaders) : [])
      .map(({ name, value }) => [name.toLowerCase(), value]));
    const names = new Set<string>();
    const headers = input.flatMap(({ name, value }) => {
      const key = name.toLowerCase();
      if (names.has(key)) throw new BadRequestException('Há cabeçalhos duplicados na instância.');
      names.add(key);
      const saved = value || previous.get(key);
      return saved ? [{ name, value: saved, secret: true }] : [];
    });
    const updated = await prisma.restService.updateMany({
      where: { id, userId: user.id, instanceHeaders: svc.instanceHeaders },
      data: { instanceHeaders: headers.length ? encryptEndpointHeaders(headers) : null },
    });
    if (!updated.count) throw new ConflictException('Os cabeçalhos foram alterados. Reabra a instância e tente novamente.');
    return this.get(user, id);
  }

  async create(user: User, input: CreateRestServiceInput) {
    this.assertSlug(input.slug);
    const existing = await prisma.restService.findUnique({
      where: { userId_slug: { userId: user.id, slug: input.slug } },
    });
    if (existing) {
      throw new ConflictException({
        message: 'Slug já usado',
        fields: { slug: 'Você já tem um serviço com este slug' },
      });
    }

    const baseUrl = await this.normalizeOptionalUrl('baseUrl', input.baseUrl);
    const docsUrl = await this.normalizeOptionalUrl('docsUrl', input.docsUrl);

    const created = await prisma.restService.create({
      data: {
        userId: user.id,
        slug: input.slug,
        name: input.name,
        description: input.description,
        baseUrl,
        docsUrl,
        sourceFormat: input.sourceFormat?.trim() || null,
      },
      include: { endpoints: { select: { enabled: true } } },
    });
    return this.serialize(created);
  }

  async update(user: User, id: string, input: UpdateRestServiceInput) {
    const svc = await this.owned(user, id);
    const data: {
      slug?: string;
      name?: string;
      description?: string;
      baseUrl?: string | null;
      docsUrl?: string | null;
    } = {};

    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;

    if (input.slug !== undefined && input.slug !== svc.slug) {
      this.assertSlug(input.slug);
      const clash = await prisma.restService.findUnique({
        where: { userId_slug: { userId: user.id, slug: input.slug } },
      });
      if (clash) {
        throw new ConflictException({
          message: 'Slug já usado',
          fields: { slug: 'Você já tem um serviço com este slug' },
        });
      }
      data.slug = input.slug;
    }

    if (input.baseUrl !== undefined) {
      data.baseUrl = await this.normalizeOptionalUrl('baseUrl', input.baseUrl);
      if (svc.definitionId && data.baseUrl !== svc.baseUrl) {
        throw new BadRequestException('Para usar outra URL base, crie uma nova instância da configuração.');
      }
    }
    if (input.docsUrl !== undefined) {
      data.docsUrl = await this.normalizeOptionalUrl('docsUrl', input.docsUrl);
    }

    const updated = await prisma.restService.update({
      where: { id: svc.id },
      data,
      include: { endpoints: { select: { enabled: true } } },
    });
    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
    return this.serialize(updated);
  }

  async updateAuth(user: User, id: string, input: UpdateRestServiceAuthInput) {
    const svc = await this.owned(user, id);
    const prevCfg = decryptServiceAuthConfig(svc.authConfig);

    if (input.type === 'none') {
      const updated = await prisma.restService.update({
        where: { id: svc.id },
        data: {
          authType: 'none',
          authConfig: null,
          authToken: null,
          authTokenExpiresAt: null,
          authStatus: 'idle',
          authLastError: null,
          authUpdatedAt: null,
          authCodeVerifier: null,
        },
        include: { endpoints: { select: { enabled: true } } },
      });
      return this.serialize(updated);
    }

    let nextCfg: RestServiceAuthConfig;
    let invalidateToken = svc.authType !== input.type;

    if (input.type === 'bearer_token') {
      const prev = prevCfg.type === 'bearer_token' ? prevCfg : null;
      const incomingToken = input.token?.trim() ?? '';
      const token = incomingToken.length > 0 ? incomingToken : prev?.token ?? '';
      if (!token) {
        throw new BadRequestException({
          message: 'Informe o Bearer token',
          fields: { token: 'Obrigatório' },
        });
      }
      const built: BearerTokenAuthConfig = {
        type: 'bearer_token',
        token,
        headerName: this.sanitizeHeaderName(input.headerName),
        tokenPrefix: input.tokenPrefix ?? 'Bearer ',
      };
      const updated = await prisma.restService.update({
        where: { id: svc.id },
        data: {
          authType: 'bearer_token',
          authConfig: encryptServiceAuthConfig(built),
          authToken: null,
          authTokenExpiresAt: null,
          authCodeVerifier: null,
          authStatus: 'active',
          authLastError: null,
          authUpdatedAt: new Date(),
        },
        include: { endpoints: { select: { enabled: true } } },
      });
      return this.serialize(updated);
    }

    if (input.type === 'oauth2_client_credentials') {
      const prev = prevCfg.type === 'oauth2_client_credentials' ? prevCfg : null;
      const tokenUrl = await this.assertRequiredUrl('tokenUrl', input.tokenUrl);
      const clientId = input.clientId.trim();
      if (!clientId) {
        throw new BadRequestException({ message: 'Informe o Client ID', fields: { clientId: 'Obrigatório' } });
      }
      const clientSecret = input.clearClientSecret
        ? ''
        : input.clientSecret && input.clientSecret.length > 0
          ? input.clientSecret
          : prev?.clientSecret ?? '';

      const built: ClientCredentialsAuthConfig = {
        type: 'oauth2_client_credentials',
        tokenUrl,
        clientId,
        clientSecret,
        scope: (input.scope ?? '').trim(),
        audience: (input.audience ?? '').trim(),
        clientAuthMethod: input.clientAuthMethod ?? 'body',
        extraParams: this.sanitizeExtraMap(input.extraParams),
        tokenPath: (input.tokenPath ?? 'access_token').trim() || 'access_token',
        expiresInPath: (input.expiresInPath ?? 'expires_in').trim() || 'expires_in',
        fallbackTtlSec: Math.max(0, Math.min(365 * 86400, Math.round(input.fallbackTtlSec ?? 3600))),
        headerName: this.sanitizeHeaderName(input.headerName),
        tokenPrefix: input.tokenPrefix ?? 'Bearer ',
        refreshMarginSec: Math.max(0, Math.min(3600, Math.round(input.refreshMarginSec ?? 60))),
        retryOn401: input.retryOn401 ?? true,
        retryOn403: input.retryOn403 ?? false,
      };
      if (
        prev &&
        (prev.tokenUrl !== built.tokenUrl ||
          prev.clientId !== built.clientId ||
          prev.clientSecret !== built.clientSecret ||
          prev.scope !== built.scope ||
          prev.audience !== built.audience ||
          prev.clientAuthMethod !== built.clientAuthMethod)
      ) {
        invalidateToken = true;
      }
      nextCfg = built;
    } else if (input.type === 'oauth2_authorization_code') {
      const prev = prevCfg.type === 'oauth2_authorization_code' ? prevCfg : null;
      const authorizationUrl = await this.assertRequiredUrl('authorizationUrl', input.authorizationUrl);
      const tokenUrl = await this.assertRequiredUrl('tokenUrl', input.tokenUrl);
      const clientId = input.clientId.trim();
      if (!clientId) {
        throw new BadRequestException({ message: 'Informe o Client ID', fields: { clientId: 'Obrigatório' } });
      }
      const clientSecret = input.clearClientSecret
        ? ''
        : input.clientSecret && input.clientSecret.length > 0
          ? input.clientSecret
          : prev?.clientSecret ?? '';

      const built: AuthorizationCodeAuthConfig = {
        type: 'oauth2_authorization_code',
        authorizationUrl,
        tokenUrl,
        clientId,
        clientSecret,
        scopes: (input.scopes ?? '').trim(),
        usePkce: input.usePkce ?? true,
        clientAuthMethod: input.clientAuthMethod ?? 'body',
        extraAuthParams: this.sanitizeExtraMap(input.extraAuthParams),
        tokenPath: (input.tokenPath ?? 'access_token').trim() || 'access_token',
        refreshTokenPath: (input.refreshTokenPath ?? 'refresh_token').trim() || 'refresh_token',
        expiresInPath: (input.expiresInPath ?? 'expires_in').trim() || 'expires_in',
        fallbackTtlSec: Math.max(0, Math.min(365 * 86400, Math.round(input.fallbackTtlSec ?? 3600))),
        headerName: this.sanitizeHeaderName(input.headerName),
        tokenPrefix: input.tokenPrefix ?? 'Bearer ',
        refreshMarginSec: Math.max(0, Math.min(3600, Math.round(input.refreshMarginSec ?? 60))),
        retryOn401: input.retryOn401 ?? true,
        retryOn403: input.retryOn403 ?? false,
      };
      if (
        prev &&
        (prev.authorizationUrl !== built.authorizationUrl ||
          prev.tokenUrl !== built.tokenUrl ||
          prev.clientId !== built.clientId ||
          prev.scopes !== built.scopes)
      ) {
        invalidateToken = true;
      }
      nextCfg = built;
    } else {
      const prev = prevCfg.type === 'custom_token' ? prevCfg : null;
      const tokenPath = (input.tokenPath ?? '').trim();
      if (!tokenPath) {
        throw new BadRequestException({
          message: 'Informe o caminho JSON do token',
          fields: { tokenPath: 'Ex.: access_token ou data.token' },
        });
      }

      let authEndpointId: string | undefined;
      let tokenUrl: string | undefined;
      if (input.source === 'endpoint') {
        if (!input.authEndpointId) {
          throw new BadRequestException({
            message: 'Selecione o endpoint de autenticação',
            fields: { authEndpointId: 'Obrigatório' },
          });
        }
        const ep = await prisma.restEndpoint.findFirst({
          where: { id: input.authEndpointId, userId: user.id, ...(svc.definitionId ? { serviceId: svc.id } : {}) },
          select: { id: true },
        });
        if (!ep) {
          throw new BadRequestException({
            message: 'Endpoint de autenticação não encontrado',
            fields: { authEndpointId: 'Selecione um endpoint válido da sua conta' },
          });
        }
        authEndpointId = ep.id;
      } else {
        tokenUrl = await this.assertRequiredUrl('tokenUrl', input.tokenUrl);
      }

      // Preservar valores de cabeçalhos secretos quando não reenviados na edição
      const prevHeadersByName = new Map((prev?.headers ?? []).map((h) => [h.name.toLowerCase(), h]));
      const mergedHeaders = (input.headers ?? [])
        .map((h) => {
          const name = h.name.trim();
          if (!name) return null;
          if (!HEADER_NAME_RE.test(name)) {
            throw new BadRequestException({ message: `Nome de cabeçalho inválido: ${name}` });
          }
          const secret = h.secret ?? true;
          const rawVal = h.value ?? '';
          const value = rawVal.length > 0 ? rawVal : secret ? (prevHeadersByName.get(name.toLowerCase())?.value ?? '') : '';
          return { name, value, secret };
        })
        .filter((h): h is { name: string; value: string; secret: boolean } => Boolean(h));

      const body =
        input.body !== undefined && input.body.length > 0
          ? input.body
          : input.keepBody
            ? (prev?.body ?? '')
            : (input.body ?? '');

      const requestBody =
        input.requestBody !== undefined && input.requestBody.length > 0
          ? input.requestBody
          : input.keepRequestBody
            ? (prev?.requestBody ?? '')
            : (input.requestBody ?? '');

      const built: CustomTokenAuthConfig = {
        type: 'custom_token',
        source: input.source,
        authEndpointId,
        requestBody,
        tokenUrl,
        method: input.method ?? 'POST',
        headers: mergedHeaders,
        bodyFormat: input.bodyFormat ?? 'json',
        body,
        tokenPath,
        expiresInPath: (input.expiresInPath ?? '').trim(),
        expiresAtPath: (input.expiresAtPath ?? '').trim(),
        fallbackTtlSec: Math.max(0, Math.min(365 * 86400, Math.round(input.fallbackTtlSec ?? 3600))),
        headerName: this.sanitizeHeaderName(input.headerName),
        tokenPrefix: input.tokenPrefix ?? 'Bearer ',
        refreshMarginSec: Math.max(0, Math.min(3600, Math.round(input.refreshMarginSec ?? 60))),
        retryOn401: input.retryOn401 ?? true,
        retryOn403: input.retryOn403 ?? false,
      };
      if (
        prev &&
        (prev.source !== built.source ||
          prev.authEndpointId !== built.authEndpointId ||
          prev.tokenUrl !== built.tokenUrl ||
          prev.tokenPath !== built.tokenPath ||
          prev.body !== built.body ||
          prev.requestBody !== built.requestBody)
      ) {
        invalidateToken = true;
      }
      nextCfg = built;
    }

    const nextStatus =
      invalidateToken || !svc.authToken
        ? input.type === 'oauth2_authorization_code'
          ? 'needs_auth'
          : 'idle'
        : svc.authStatus;

    const updated = await prisma.restService.update({
      where: { id: svc.id },
      data: {
        authType: input.type as RestServiceAuthType,
        authConfig: encryptServiceAuthConfig(nextCfg),
        ...(invalidateToken ? { authToken: null, authTokenExpiresAt: null, authCodeVerifier: null } : {}),
        authStatus: nextStatus,
        authLastError: null,
      },
      include: { endpoints: { select: { enabled: true } } },
    });
    return this.serialize(updated);
  }

  async refreshAuth(user: User, id: string) {
    const svc = await this.owned(user, id);
    try {
      const { durationMs } = await refreshServiceAuthToken(svc.id, user.id);
      const reloaded = await this.owned(user, id);
      return { service: this.serialize(reloaded), durationMs };
    } catch (err) {
      if (err instanceof RestServiceAuthError) {
        throw new BadRequestException({ message: err.message, code: err.code });
      }
      throw new BadRequestException({ message: 'Não foi possível renovar o token do serviço.', code: 'AUTH_REFRESH_FAILED' });
    }
  }

  async startOAuth(user: User, id: string) {
    const svc = await this.owned(user, id);
    try {
      return await startServiceOAuthAuthorization(svc.id, user.id);
    } catch (err) {
      if (err instanceof RestServiceAuthError) {
        throw new BadRequestException({ message: err.message, code: err.code });
      }
      throw new BadRequestException({ message: 'Não foi possível iniciar o fluxo OAuth.', code: 'OAUTH_START_FAILED' });
    }
  }

  async disconnectAuth(user: User, id: string) {
    const svc = await this.owned(user, id);
    const updated = await prisma.restService.update({
      where: { id: svc.id },
      data: {
        authToken: null,
        authTokenExpiresAt: null,
        authCodeVerifier: null,
        authLastError: null,
        authStatus: svc.authType === 'oauth2_authorization_code' ? 'needs_auth' : 'idle',
      },
      include: { endpoints: { select: { enabled: true } } },
    });
    return this.serialize(updated);
  }

  async handleOAuthCallback(state: string, code: string) {
    return completeServiceOAuthCallback(state, code);
  }

  async remove(user: User, id: string, deleteEndpoints = false) {
    const svc = await this.owned(user, id);
    if (svc.definitionId && !deleteEndpoints) {
      throw new BadRequestException('Confirme a exclusão dos endpoints junto com a instância.');
    }
    if (deleteEndpoints) {
      await prisma.$transaction([
        prisma.restEndpoint.deleteMany({ where: { userId: user.id, serviceId: svc.id } }),
        prisma.restService.delete({ where: { id: svc.id } }),
      ]);
    } else {
      await prisma.restService.delete({ where: { id: svc.id } });
    }
    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
  }
}
