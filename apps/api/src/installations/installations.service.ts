import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import {
  SLUG_RE,
  assertPublicUrl,
  configuredEndpointIds,
  decryptJson,
  encryptJson,
  installationConfig,
  loadInstallation,
  maskConfig,
  OAuthPinError,
  officialAvailable,
  officialUsesAutomaticOAuth,
  ensureOAuthPin,
  logUpstreamError,
  oauthFetchFor,
  oauthProviderFor,
  oauthProviderGuide,
  publicUpstreamError,
  publicUpstreamErrorText,
  prisma,
  probeOAuthRegistration,
  refreshToolCache,
  remotePool,
  stopStdio,
  validateConfigValues,
  verifyUpstreamState,
  env,
  UPSTREAM_CALLBACK_PATH,
  upstreamClientMetadataUrl,
  type HttpMethod,
  type OAuthRegistrationProbe,
  type InstallationConfig,
  type Prisma,
  type User,
} from '@plugway/core';

const UID_MIN = 20000;
const UID_MAX = 29899; // 29900+ reservado ao selftest/healthcheck do runner

export type CreateInstallation =
  | {
      source: 'template';
      templateId: string;
      slug: string;
      name: string;
      logoUrl?: string | null;
      values: Record<string, string>;
      oauthClient?: { clientId: string; clientSecret?: string };
      oauthScopes?: string;
      endpointIds?: string[];
    }
  | {
      source: 'remote';
      url: string;
      transport: 'http' | 'sse';
      slug: string;
      name: string;
      logoUrl?: string | null;
      upstreamAuth: 'none' | 'headers' | 'oauth';
      headers: { name: string; value: string }[];
      oauthClient?: { clientId: string; clientSecret?: string };
      oauthScopes?: string;
    };

export interface UpdateInstallation {
  name?: string;
  slug?: string;
  logoUrl?: string | null;
  url?: string;
  transport?: 'http' | 'sse';
  upstreamAuth?: 'none' | 'headers' | 'oauth';
  values?: Record<string, string>;
  headers?: { name: string; value?: string }[];
  /** clientId vazio ou null remove o client próprio; clientSecret vazio mantém o guardado. */
  oauthClient?: { clientId: string; clientSecret?: string } | null;
  oauthScopes?: string;
  endpointIds?: string[];
  enabled?: boolean;
}

const listInclude = {
  template: { select: { id: true, name: true, slug: true, category: true, logoUrl: true, transport: true, runtime: true, packageRef: true, status: true } },
  toolCache: { select: { tools: true, refreshedAt: true } },
} satisfies Prisma.InstallationInclude;

@Injectable()
export class InstallationsService {
  private readonly log = new Logger('Installations');

  private async owned(user: User, id: string) {
    const inst = await prisma.installation.findFirst({ where: { id, userId: user.id }, include: { template: true } });
    if (!inst) throw new NotFoundException('Instalação não encontrada');
    return inst;
  }

  private assertSlug(slug: string) {
    if (!SLUG_RE.test(slug)) {
      throw new BadRequestException({ message: 'Slug inválido', fields: { slug: 'Use 2–40 letras minúsculas, números ou hífen' } });
    }
  }

  private async allocateUid(): Promise<number> {
    const used = new Set(
      (await prisma.installation.findMany({ where: { sandboxUid: { not: null } }, select: { sandboxUid: true } })).map(
        (r) => r.sandboxUid!,
      ),
    );
    for (let uid = UID_MIN; uid <= UID_MAX; uid++) if (!used.has(uid)) return uid;
    throw new ConflictException('Sem uids de sandbox livres');
  }

  /** Dispara a atualização do cache sem segurar a resposta (npx pode levar segundos). */
  refreshInBackground(id: string) {
    void refreshToolCache(id).catch((err) => this.log.error(`refresh ${id}: ${err}`));
  }

  async list(user: User) {
    const rows = await prisma.installation.findMany({
      where: { userId: user.id },
      include: listInclude,
      orderBy: { createdAt: 'desc' },
    });
    const hasBuiltin = rows.some((r) => r.transport === 'builtin');
    const endpoints = hasBuiltin
      ? await prisma.restEndpoint.findMany({
          where: { userId: user.id },
          select: {
            id: true,
            slug: true,
            name: true,
            method: true,
            url: true,
            enabled: true,
            service: { select: { id: true, slug: true, name: true } },
          },
          orderBy: [{ enabled: 'desc' }, { slug: 'asc' }],
        })
      : [];
    return rows.map((r) => this.summary(r, endpoints));
  }

  private summary(
    r: Prisma.InstallationGetPayload<{ include: typeof listInclude }>,
    userEndpoints: {
      id: string;
      slug: string;
      name: string;
      method: HttpMethod;
      url: string;
      enabled: boolean;
      service?: { id: string; slug: string; name: string } | null;
    }[] = [],
  ) {
    const rawTools = (r.toolCache?.tools as { name: string; description?: string; annotations?: { readOnlyHint?: boolean } }[] | undefined) ?? [];
    const tools = rawTools.map((t) => ({
      name: t.name,
      description: t.description ? t.description.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim().slice(0, 140) : '',
      readOnly: t.annotations?.readOnlyHint === true,
    }));
    const instEndpointIds = r.transport === 'builtin' ? configuredEndpointIds(r) : null;
    const endpoints =
      r.transport === 'builtin'
        ? (instEndpointIds ? userEndpoints.filter((e) => instEndpointIds.includes(e.id)) : userEndpoints)
        : undefined;
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      logoUrl: r.logoUrl ?? r.template?.logoUrl ?? null,
      customLogoUrl: r.logoUrl ?? null,
      transport: r.transport,
      url: r.url,
      upstreamAuth: r.upstreamAuth,
      status: r.status,
      lastError: r.lastError,
      template: r.template,
      toolCount: rawTools.length,
      tools,
      ...(endpoints !== undefined ? { endpoints } : {}),
      toolsRefreshedAt: r.toolCache?.refreshedAt ?? null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  async get(user: User, id: string) {
    const inst = await prisma.installation.findFirst({
      where: { id, userId: user.id },
      include: { ...listInclude, template: true, oauthToken: { select: { tokens: true, expiresAt: true } } },
    });
    if (!inst) throw new NotFoundException('Instalação não encontrada');
    const config = installationConfig(inst);
    const newer = inst.template
      ? await prisma.template.findFirst({
          where: { supersedesId: inst.template.id, status: 'approved' },
          select: { id: true, packageRef: true, url: true, createdAt: true, official: true, slug: true, oauthTokenEndpoint: true },
        })
      : null;
    // Versão oficial só aparece quando está configurada neste ambiente (RN-OC-046).
    const newerVersion = newer && officialAvailable(newer)
      ? { id: newer.id, packageRef: newer.packageRef, url: newer.url, createdAt: newer.createdAt, official: newer.official }
      : null;
    return {
      ...this.summary(inst),
      template: inst.template && {
        id: inst.template.id,
        name: inst.template.name,
        slug: inst.template.slug,
        logoUrl: inst.template.logoUrl,
        transport: inst.template.transport,
        runtime: inst.template.runtime,
        packageRef: inst.template.packageRef,
        configSchema: inst.template.configSchema,
        upstreamAuth: inst.template.upstreamAuth,
        official: inst.template.official,
        setupGuide: inst.template.setupGuide,
        usageGuide: inst.template.usageGuide,
        videoUrl: inst.template.videoUrl,
      },
      config: maskConfig(inst.template?.configSchema, config),
      endpointIds: inst.transport === 'builtin' ? (config.endpointIds ?? []) : undefined,
      oauth:
        inst.upstreamAuth === 'oauth'
          ? {
              callbackUrl: env.appUrl.replace(/\/+$/, '') + UPSTREAM_CALLBACK_PATH,
              clientMetadataUrl: upstreamClientMetadataUrl() ?? null,
              clientId: config.oauthClient?.clientId ?? null,
              hasClientSecret: Boolean(config.oauthClient?.clientSecret),
              scopes: config.oauthScopes ?? null,
              templateClient: Boolean(inst.template?.oauthClientId),
              defaultScopes: inst.template?.oauthScopes ?? null,
              connected: Boolean(inst.oauthToken?.tokens),
              expiresAt: inst.oauthToken?.expiresAt ?? null,
            }
          : null,
      tools: inst.toolCache?.tools ?? [],
      newerVersion,
    };
  }

  private async assertOwnEndpoints(userId: string, ids: string[] | undefined): Promise<string[] | undefined> {
    if (!ids) return undefined;
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const count = await prisma.restEndpoint.count({ where: { userId, id: { in: unique } } });
    if (count !== unique.length) {
      throw new BadRequestException({ message: 'Endpoint REST inválido', fields: { endpointIds: 'Endpoint REST inválido' } });
    }
    return unique;
  }

  async create(user: User, input: CreateInstallation) {
    this.assertSlug(input.slug);
    if (await prisma.installation.findUnique({ where: { userId_slug: { userId: user.id, slug: input.slug } } })) {
      throw new ConflictException({ message: 'Slug já usado', fields: { slug: 'Você já tem uma instalação com este slug' } });
    }

    let data: Prisma.InstallationUncheckedCreateInput;
    if (input.source === 'template') {
      const t = await prisma.template.findFirst({
        where: {
          id: input.templateId,
          status: 'approved',
          OR: [{ visibility: 'public' }, { authorId: user.id }],
        },
      });
      if (!t) throw new NotFoundException('Template não encontrado ou não aprovado');
      if (!officialAvailable(t)) throw new BadRequestException({ code: 'OFFICIAL_APP_UNAVAILABLE', message: 'Este conector oficial ainda não está configurado neste ambiente.' });
      const errors = validateConfigValues(t.configSchema, input.values);
      if (Object.keys(errors).length) throw new BadRequestException({ message: 'Preencha os campos obrigatórios', fields: prefix(errors) });
      const endpointIds = t.transport === 'builtin' ? await this.assertOwnEndpoints(user.id, input.endpointIds) : undefined;
      data = {
        userId: user.id,
        templateId: t.id,
        slug: input.slug,
        name: input.name,
        logoUrl: input.logoUrl ?? null,
        transport: t.transport,
        url: t.url,
        upstreamAuth: t.upstreamAuth,
        config: encryptJson({
          values: input.values,
          oauthClient: input.oauthClient?.clientId ? input.oauthClient : undefined,
          oauthScopes: input.oauthScopes || undefined,
          ...(endpointIds?.length ? { endpointIds } : {}),
        } satisfies InstallationConfig),
        sandboxUid: t.transport === 'stdio' ? await this.allocateUid() : null,
      };
    } else {
      await this.assertUrl(input.url);
      data = {
        userId: user.id,
        slug: input.slug,
        name: input.name,
        logoUrl: input.logoUrl ?? null,
        transport: input.transport,
        url: input.url,
        upstreamAuth: input.upstreamAuth,
        config: encryptJson({
          values: {},
          headers: input.headers.filter((h) => h.name),
          oauthClient: input.oauthClient?.clientId ? input.oauthClient : undefined,
          oauthScopes: input.oauthScopes || undefined,
        } satisfies InstallationConfig),
      };
    }
    const status = data.upstreamAuth === 'oauth' ? 'needs_auth' : 'pending';
    const inst = await prisma.installation.create({ data: { ...data, status } });
    if (status === 'pending') {
      if (inst.transport === 'builtin') await refreshToolCache(inst.id);
      else this.refreshInBackground(inst.id);
    }
    return { id: inst.id };
  }

  private async assertUrl(url: string) {
    try {
      await assertPublicUrl(url);
    } catch (err) {
      throw new BadRequestException({ message: 'URL inválida', fields: { url: (err as Error).message } });
    }
  }

  async update(user: User, id: string, input: UpdateInstallation) {
    const inst = await this.owned(user, id);
    const data: Prisma.InstallationUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.logoUrl !== undefined) data.logoUrl = input.logoUrl;
    if (input.slug !== undefined && input.slug !== inst.slug) {
      this.assertSlug(input.slug);
      const clash = await prisma.installation.findUnique({ where: { userId_slug: { userId: user.id, slug: input.slug } } });
      if (clash) throw new ConflictException({ message: 'Slug já usado', fields: { slug: 'Slug já usado' } });
      data.slug = input.slug;
    }
    if (input.url !== undefined && !inst.templateId) {
      await this.assertUrl(input.url);
      data.url = input.url;
    }
    let reconnect = false;
    let skipBackgroundRefresh = false;
    const isCustomRemote = !inst.templateId && (inst.transport === 'http' || inst.transport === 'sse');
    const nextAuth = isCustomRemote && input.upstreamAuth !== undefined ? input.upstreamAuth : inst.upstreamAuth;
    if (isCustomRemote && input.transport !== undefined && input.transport !== inst.transport) {
      data.transport = input.transport;
      reconnect = true;
    }
    if (isCustomRemote && input.upstreamAuth !== undefined && input.upstreamAuth !== inst.upstreamAuth) {
      data.upstreamAuth = input.upstreamAuth;
      await prisma.upstreamOAuthToken.deleteMany({ where: { installationId: id } });
      if (input.upstreamAuth === 'oauth') {
        data.status = 'needs_auth';
        data.lastError = null;
        skipBackgroundRefresh = true;
      } else {
        data.status = 'pending';
        data.lastError = null;
      }
      reconnect = true;
    }
    if (
      input.values ||
      input.headers ||
      input.oauthClient !== undefined ||
      input.oauthScopes !== undefined ||
      (inst.transport === 'builtin' && input.endpointIds !== undefined)
    ) {
      const current = decryptJson<InstallationConfig>(inst.config, { values: {} });
      const values = { ...current.values };
      // Campo vazio = manter o valor guardado (segredos não voltam para o cliente).
      for (const [k, v] of Object.entries(input.values ?? {})) if (v !== '') values[k] = v;
      if (inst.template) {
        const errors = validateConfigValues(inst.template.configSchema, values);
        if (Object.keys(errors).length) throw new BadRequestException({ message: 'Preencha os campos obrigatórios', fields: prefix(errors) });
      }
      let headers = current.headers;
      if (input.headers) {
        headers = input.headers
          .filter((h) => h.name)
          .map((h) => ({ name: h.name, value: h.value || current.headers?.find((c) => c.name === h.name)?.value || '' }));
      }
      let oauthClient = current.oauthClient;
      if (input.oauthClient === null || input.oauthClient?.clientId === '') oauthClient = undefined;
      else if (input.oauthClient) {
        const sameClient = current.oauthClient?.clientId === input.oauthClient.clientId;
        oauthClient = {
          clientId: input.oauthClient.clientId,
          clientSecret: input.oauthClient.clientSecret || (sameClient ? current.oauthClient?.clientSecret : undefined),
        };
      }
      const oauthScopes = input.oauthScopes !== undefined ? input.oauthScopes || undefined : current.oauthScopes;
      const endpointIds =
        inst.transport === 'builtin' && input.endpointIds !== undefined
          ? await this.assertOwnEndpoints(user.id, input.endpointIds)
          : current.endpointIds;
      const clientChanged = oauthClient?.clientId !== current.oauthClient?.clientId || oauthScopes !== current.oauthScopes;
      data.config = encryptJson({
        values,
        headers,
        oauthClient,
        oauthScopes,
        ...(endpointIds?.length ? { endpointIds } : {}),
      } satisfies InstallationConfig);
      // Trocar client ou escopos invalida a autorização anterior.
      if (clientChanged) {
        await prisma.upstreamOAuthToken.deleteMany({ where: { installationId: id } });
        if (nextAuth === 'oauth') {
          data.status = 'needs_auth';
          data.lastError = null;
          skipBackgroundRefresh = true;
        }
      }
      reconnect = true;
    }
    if (input.enabled === false) data.status = 'disabled';
    if (input.enabled === true && inst.status === 'disabled') {
      data.status = 'pending';
      reconnect = true;
    }
    if (data.url) reconnect = true;
    await prisma.installation.update({ where: { id }, data });
    if (reconnect || input.enabled === false) await this.disconnect(inst);
    if (reconnect && !skipBackgroundRefresh) {
      if (inst.transport === 'builtin') await refreshToolCache(id);
      else this.refreshInBackground(id);
    }
    return this.get(user, id);
  }

  private async disconnect(inst: { id: string; transport: string }) {
    if (inst.transport === 'builtin') return;
    if (inst.transport === 'stdio') await stopStdio(inst.id);
    else await remotePool.drop(inst.id);
  }

  async remove(user: User, id: string) {
    const inst = await this.owned(user, id);
    await this.disconnect(inst);
    // RN-07: cascade remove a instalação de todos os escopos.
    await prisma.installation.delete({ where: { id } });
  }

  async refresh(user: User, id: string) {
    const inst = await this.owned(user, id);
    await this.disconnect(inst);
    await refreshToolCache(id);
    return this.get(user, id);
  }

  /** CU-08: migra para a versão aprovada mais nova do template. */
  async upgrade(user: User, id: string) {
    const inst = await this.owned(user, id);
    if (!inst.templateId) throw new BadRequestException('Instalação sem template');
    const newer = await prisma.template.findFirst({ where: { supersedesId: inst.templateId, status: 'approved' } });
    if (!newer) throw new BadRequestException('Nenhuma versão nova aprovada');
    if (!officialAvailable(newer)) throw new BadRequestException({ code: 'OFFICIAL_APP_UNAVAILABLE', message: 'A nova versão oficial ainda não está configurada neste ambiente.' });
    await this.disconnect(inst);
    // Migrar para um oficial troca o app OAuth: os tokens antigos não valem para o novo client,
    // salvo quando o usuário usa o próprio app (que continua tendo prioridade).
    const switchesClient = newer.official && newer.upstreamAuth === 'oauth' && !installationConfig(await loadInstallation(id)).oauthClient?.clientId;
    if (switchesClient) await prisma.upstreamOAuthToken.deleteMany({ where: { installationId: id } });
    await prisma.installation.update({
      where: { id },
      data: {
        templateId: newer.id, transport: newer.transport, url: newer.url, upstreamAuth: newer.upstreamAuth,
        status: switchesClient ? 'needs_auth' : 'pending', ...(switchesClient ? { lastError: null } : {}),
      },
    });
    if (switchesClient) return this.get(user, id);
    this.refreshInBackground(id);
    return this.get(user, id);
  }

  /**
   * Diz, antes do clique em Autorizar, se o provedor aceita registro automático (CIMD/DCR)
   * ou se o usuário precisa informar Client ID / Secret do próprio app OAuth.
   */
  async oauthRegistration(user: User, id: string, fresh = false) {
    const owned = await this.owned(user, id);
    if (owned.upstreamAuth !== 'oauth' || !owned.url) throw new BadRequestException('Esta instalação não usa OAuth');
    const inst = await loadInstallation(id);
    const cfg = installationConfig(inst);
    const hasClient = Boolean(cfg.oauthClient?.clientId || inst.template?.oauthClientId || (inst.template?.official && !officialUsesAutomaticOAuth(inst.template.slug)));
    const probe = await probeOAuthRegistration(inst.url!, { noCache: fresh });
    return registrationResult(probe, hasClient);
  }

  /** Mesma checagem para a tela de instalação (template do catálogo ou URL remota ainda não salva). */
  async probeOAuth(user: User, input: { templateId?: string; url?: string }) {
    if (input.templateId) {
      const t = await prisma.template.findFirst({
        where: { id: input.templateId, status: 'approved', OR: [{ visibility: 'public' }, { authorId: user.id }] },
        select: { slug: true, url: true, upstreamAuth: true, oauthClientId: true, official: true },
      });
      if (!t) throw new NotFoundException('Template não encontrado ou não aprovado');
      if (t.upstreamAuth !== 'oauth' || !t.url) throw new BadRequestException('Este conector não usa OAuth');
      return registrationResult(await probeOAuthRegistration(t.url), Boolean(t.oauthClientId || (t.official && !officialUsesAutomaticOAuth(t.slug))));
    }
    if (!input.url) throw new BadRequestException('Informe templateId ou url');
    await this.assertUrl(input.url);
    return registrationResult(await probeOAuthRegistration(input.url), false);
  }

  async startOAuth(user: User, id: string) {
    const owned = await this.owned(user, id);
    if (owned.upstreamAuth !== 'oauth' || !owned.url) throw new BadRequestException('Esta instalação não usa OAuth');
    const inst = await loadInstallation(id);
    const cfg = installationConfig(inst);
    if (inst.template && !officialAvailable(inst.template)) {
      throw new BadRequestException({ code: 'OFFICIAL_APP_UNAVAILABLE', message: 'O app OAuth deste conector oficial não está configurado neste ambiente. Avise o administrador.' });
    }
    const hasClient = Boolean(cfg.oauthClient?.clientId || inst.template?.oauthClientId || (inst.template?.official && !officialUsesAutomaticOAuth(inst.template.slug)));
    if (!hasClient && !inst.template?.official) {
      const probe = await probeOAuthRegistration(inst.url!);
      if (probe.mode === 'manual') throw oauthClientRequired(probe);
    }
    const provider = oauthProviderFor(inst);
    try {
      // RN-OC-001: com client estático, fixa o servidor de autorização antes de enviar o usuário ao provedor.
      await ensureOAuthPin(inst, provider);
      const scope = inst.template?.official ? cfg.oauthScopes || inst.template.oauthScopes || undefined : undefined;
      const result = await auth(provider, { serverUrl: inst.url!, scope, fetchFn: oauthFetchFor(inst) });
      if (result === 'AUTHORIZED') {
        await refreshToolCache(id);
        return { authorized: true };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logUpstreamError(`startOAuth ${id}`, err);
      if (err instanceof OAuthPinError) await this.markOAuthFailure(id, err);
      if (!hasClient && /regist/i.test(msg)) {
        throw oauthClientRequired(await probeOAuthRegistration(inst.url!, { noCache: true }));
      }
      throw new BadRequestException({ message: oauthErrorMessage(err), code: publicUpstreamError(err).code });
    }
    return { authorizationUrl: provider.authorizationUrl?.toString() };
  }

  /** Callback do OAuth upstream. Exige que a sessão seja do dono que iniciou o fluxo. */
  async finishOAuth(sessionUserId: string, state: string, code: string) {
    const parsed = verifyUpstreamState(state);
    if (!parsed) throw new BadRequestException('Link de autorização inválido ou expirado');
    if (parsed.userId !== sessionUserId) throw new BadRequestException('Entre com a conta que iniciou a conexão');
    const inst = await loadInstallation(parsed.installationId);
    if (inst.userId !== parsed.userId) throw new BadRequestException('Instalação inválida');
    const provider = oauthProviderFor(inst);
    await provider.assertNonce(parsed.nonce);
    try {
      await auth(provider, { serverUrl: inst.url!, authorizationCode: code, fetchFn: oauthFetchFor(inst) });
    } catch (err) {
      logUpstreamError(`finishOAuth ${inst.id}`, err);
      await this.markOAuthFailure(inst.id, err);
      throw new BadRequestException({ message: oauthErrorMessage(err), code: publicUpstreamError(err).code });
    } finally {
      // O verifier é de uso único, inclusive quando a troca do code falha.
      await prisma.upstreamOAuthToken.updateMany({ where: { installationId: inst.id }, data: { codeVerifier: null } });
    }
    await remotePool.drop(inst.id);
    await refreshToolCache(inst.id);
    return inst.id;
  }

  /** Falha OAuth: status needs_auth com erro sanitizado (RN-OC-003). */
  private async markOAuthFailure(id: string, err: unknown) {
    await prisma.installation
      .update({ where: { id }, data: { status: 'needs_auth', lastError: publicUpstreamErrorText(err) } })
      .catch(() => undefined);
  }

  async disconnectOAuth(user: User, id: string) {
    await this.owned(user, id);
    const inst = await loadInstallation(id);
    await oauthProviderFor(inst).disconnect();
    await remotePool.drop(id);
    await prisma.installation.update({ where: { id }, data: { status: 'needs_auth', lastError: null } });
    return this.get(user, id);
  }
}

export const OAUTH_CLIENT_REQUIRED = 'oauth_client_required';

function registrationResult(probe: OAuthRegistrationProbe, hasClient: boolean) {
  const { error: _error, ...rest } = probe;
  return {
    ...rest,
    hasClient,
    /** true = esconder "Autorizar" e pedir Client ID / Secret antes. */
    needsClient: probe.mode === 'manual' && !hasClient,
    callbackUrl: env.appUrl.replace(/\/+$/, '') + UPSTREAM_CALLBACK_PATH,
  };
}

/** Erro estruturado: a interface abre o formulário de Client ID / Secret em vez de só mostrar um toast. */
function oauthClientRequired(probe: OAuthRegistrationProbe) {
  const guide = probe.guide ?? oauthProviderGuide(probe.issuer, probe.authorizationServerUrl);
  return new BadRequestException({
    code: OAUTH_CLIENT_REQUIRED,
    message: `${guide ? `O ${guide.name}` : 'Este provedor'} não aceita registro automático de cliente. Informe o Client ID${
      guide?.requiresSecret ? ' e o Client Secret' : ''
    } do seu app OAuth para conectar.`,
    guide,
  });
}

/** Mensagem útil quando o provedor não aceita CIMD nem registro dinâmico (DCR). */
export function oauthErrorMessage(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (/regist/i.test(msg)) {
    if (!upstreamClientMetadataUrl()) {
      return 'Este provedor não aceita registro dinâmico (DCR) e o registro automático CIMD exige APP_URL em HTTPS. Configure APP_URL em HTTPS ou informe um Client ID/Secret em "Usar meu app OAuth".';
    }
    return 'Este provedor não aceita registro automático de cliente (nem CIMD nem DCR). Crie um app OAuth no provedor usando a URL de callback do Plugway e informe o Client ID (e Secret, se houver) em "Usar meu app OAuth".';
  }
  // RN-OC-003: nunca devolve a mensagem bruta do provedor ou do SDK.
  return `Falha no OAuth: ${publicUpstreamError(err).message}`;
}

function prefix(errors: Record<string, string>) {
  return Object.fromEntries(Object.entries(errors).map(([k, v]) => [`values.${k}`, v]));
}
