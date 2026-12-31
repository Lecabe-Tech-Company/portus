import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, HttpException, Logger } from '@nestjs/common';
import {
  NEW_ENDPOINT_RESPONSE_POLICY,
  SLUG_RE,
  assertRestEndpointInstanceUnchanged,
  RestApiDefinitionError,
  compileRestReferences, replaceRestReferences, adminMappings, RestReferenceError,
  assertPublicEndpointUrl,
  decryptEndpointHeaders,
  encryptEndpointHeaders,
  executeRestEndpoint,
  maskEndpointHeaders,
  normalizeUrlParams,
  hiddenQueryParamsError,
  parseEndpointHooks,
  parseUrlParams,
  prisma,
  Prisma,
  refreshUserBuiltinInstallations,
  RestValidationError,
  publicRestError,
  type EndpointHooksConfig,
  type RestResponsePolicy,
  type HttpMethod,
  type RestCallInput,
  type RestEndpoint,
  type RestHeaderSecret,
  type UrlParamMapping,
  type User,
} from '@plugway/core';

export interface CreateRestEndpointInput {
  slug: string;
  name: string;
  description: string;
  serviceId?: string | null;
  useServiceAuth?: boolean;
  method: HttpMethod;
  url: string;
  headers: { name: string; value?: string; secret?: boolean; template?: string | null }[];
  urlParams: UrlParamMapping[];
  inputSchema?: Record<string, unknown> | null;
  outputSchema?: Record<string, unknown> | null;
  timeoutMs: number;
  enabled: boolean;
  responsePolicy?: RestResponsePolicy;
  hooks?: EndpointHooksConfig;
}

export interface UpdateRestEndpointInput {
  slug?: string;
  name?: string;
  description?: string;
  serviceId?: string | null;
  useServiceAuth?: boolean;
  method?: HttpMethod;
  url?: string;
  headers?: { name: string; value?: string; secret?: boolean; template?: string | null }[];
  urlParams?: UrlParamMapping[];
  inputSchema?: Record<string, unknown> | null;
  outputSchema?: Record<string, unknown> | null;
  timeoutMs?: number;
  enabled?: boolean;
  responsePolicy?: RestResponsePolicy;
  hooks?: EndpointHooksConfig;
}

const MAX_SCHEMA_BYTES = 64 * 1024;
const serviceInclude = { service: { select: { id: true, slug: true, name: true, authType: true, authStatus: true } } } as const;
type RestEndpointWithService = RestEndpoint & {
  service?: { id: string; slug: string; name: string; authType: string; authStatus: string } | null;
};

@Injectable()
export class RestEndpointsService {
  private readonly logger = new Logger(RestEndpointsService.name);
  private referenceError(error: unknown): never {
    if (error instanceof RestReferenceError) throw new BadRequestException({ message: error.message, code: 'REST_REFERENCE_INVALID' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003', 'P2025', 'P2034'].includes(error.code)) {
      throw new ConflictException('Configuração alterada ou referência em conflito. Recarregue e tente novamente.');
    }
    throw new HttpException('Não foi possível salvar o endpoint.', 503);
  }
  private async owned(user: User, id: string): Promise<RestEndpointWithService> {
    const ep = await prisma.restEndpoint.findFirst({ where: { id, userId: user.id }, include: serviceInclude });
    if (!ep) throw new NotFoundException('Endpoint REST não encontrado');
    return ep;
  }

  private async assertOwnService(user: User, serviceId: string | null | undefined): Promise<string | null> {
    if (!serviceId) return null;
    const svc = await prisma.restService.findFirst({ where: { id: serviceId, userId: user.id }, select: { id: true } });
    if (!svc) {
      throw new BadRequestException({
        message: 'Serviço inválido',
        fields: { serviceId: 'Serviço não encontrado na sua conta' },
      });
    }
    return svc.id;
  }

  private assertSlug(slug: string) {
    if (!SLUG_RE.test(slug)) {
      throw new BadRequestException({
        message: 'Slug inválido',
        fields: { slug: 'Use 2–40 letras minúsculas, números ou hífen' },
      });
    }
  }

  private async assertUrl(url: string) {
    try {
      await assertPublicEndpointUrl(url);
    } catch (err) {
      throw new BadRequestException({ message: 'URL inválida', fields: { url: (err as Error).message } });
    }
  }

  private assertSchemaSize(field: 'inputSchema' | 'outputSchema', schema: Record<string, unknown> | null | undefined) {
    if (!schema) return;
    if (Buffer.byteLength(JSON.stringify(schema)) > MAX_SCHEMA_BYTES) {
      throw new BadRequestException({
        message: 'Schema muito grande',
        fields: { [field]: 'O schema deve ter no máximo 64 KB' },
      });
    }
  }

  private assertHeaderNamesUnique(headers: { name: string }[]) {
    const seen = new Set<string>();
    for (const header of headers) {
      const name = header.name.trim().toLowerCase();
      if (!name) continue;
      if (seen.has(name)) throw new BadRequestException('Cabeçalho duplicado');
      seen.add(name);
    }
  }

  private assertUrlParamsUnique(params: UrlParamMapping[]): UrlParamMapping[] {
    const seenPath = new Set<string>();
    for (const p of params) {
      if (p.in === 'path') {
        if (seenPath.has(p.name)) {
          throw new BadRequestException({
            message: 'Parâmetro de path duplicado',
            fields: { urlParams: `Parâmetro "${p.name}" (path) duplicado` },
          });
        }
        seenPath.add(p.name);
      }
    }
    const normalized = normalizeUrlParams(params);
    const hiddenError = hiddenQueryParamsError(normalized);
    if (hiddenError) {
      throw new BadRequestException({ message: hiddenError, fields: { urlParams: hiddenError } });
    }
    return normalized;
  }

  private async assertHooks(user: User, hooks: EndpointHooksConfig | undefined, selfId?: string): Promise<EndpointHooksConfig> {
    const parsed = parseEndpointHooks(hooks ?? { pre: [], post: [] });
    const allIds = [...new Set([...parsed.pre, ...parsed.post].map((h) => h.endpointId))];
    if (selfId && allIds.includes(selfId)) {
      throw new BadRequestException({
        message: 'Um endpoint não pode chamar a si mesmo como pré ou pós-chamada.',
        fields: { hooks: 'Auto-referência não permitida' },
      });
    }
    if (allIds.length) {
      const count = await prisma.restEndpoint.count({ where: { userId: user.id, id: { in: allIds } } });
      if (count !== allIds.length) {
        throw new BadRequestException({
          message: 'Endpoint auxiliar inválido em pré/pós-chamadas.',
          fields: { hooks: 'Um ou mais endpoints referenciados não pertencem à sua conta' },
        });
      }
    }
    return parsed;
  }

  private summary(ep: RestEndpointWithService) {
    const headers = decryptEndpointHeaders(ep.headers);
    const urlParams = parseUrlParams(ep.urlParams);
    const hooks = parseEndpointHooks((ep as { hooks?: unknown }).hooks);
    return {
      id: ep.id,
      slug: ep.slug,
      name: ep.name,
      description: ep.description,
      serviceId: ep.serviceId ?? null,
      service: ep.service ?? null,
      useServiceAuth: ep.useServiceAuth,
      method: ep.method,
      url: ep.url,
      urlParamsCount: urlParams.length,
      headerCount: headers.length,
      preHooksCount: hooks.pre.length,
      postHooksCount: hooks.post.length,
      hasInputSchema: Boolean(ep.inputSchema && Object.keys(ep.inputSchema as object).length > 0),
      hasOutputSchema: Boolean(ep.outputSchema && Object.keys(ep.outputSchema as object).length > 0),
      timeoutMs: ep.timeoutMs,
      responsePolicy: ep.responsePolicy,
      enabled: ep.enabled,
      createdAt: ep.createdAt,
      updatedAt: ep.updatedAt,
    };
  }

  private async detail(ep: RestEndpointWithService) {
    const headers = decryptEndpointHeaders(ep.headers);
    const urlParams = parseUrlParams(ep.urlParams);
    const hooks = parseEndpointHooks((ep as { hooks?: unknown }).hooks);
    const hookIds = [...new Set([...hooks.pre, ...hooks.post].map((h) => h.endpointId))];
    const targets = hookIds.length
      ? await prisma.restEndpoint.findMany({
          where: { userId: ep.userId, id: { in: hookIds } },
          select: { id: true, name: true, slug: true, method: true, enabled: true },
        })
      : [];
    const byId = new Map(targets.map((t) => [t.id, t]));
    const hydrate = (steps: EndpointHooksConfig['pre']) =>
      steps.map((s) => {
        const target = byId.get(s.endpointId);
        return {
          ...s,
          endpointName: target?.name,
          endpointSlug: target?.slug,
          endpointMethod: target?.method,
          endpointEnabled: target?.enabled,
        };
      });
    return {
      ...this.summary(ep),
      headers: maskEndpointHeaders(headers),
      urlParams: adminMappings(urlParams),
      inputSchema: ep.inputSchema ?? null,
      outputSchema: ep.outputSchema ?? null,
      hooks: { pre: hydrate(hooks.pre), post: hydrate(hooks.post) },
    };
  }

  async list(user: User) {
    const rows = await prisma.restEndpoint.findMany({
      where: { userId: user.id },
      include: serviceInclude,
      orderBy: [{ enabled: 'desc' }, { slug: 'asc' }],
    });
    return rows.map((ep) => this.summary(ep));
  }

  async get(user: User, id: string) {
    const ep = await this.owned(user, id);
    return this.detail(ep);
  }

  async create(user: User, input: CreateRestEndpointInput) {
    this.assertSlug(input.slug);
    await this.assertUrl(input.url);
    const normalizedUrlParams = this.assertUrlParamsUnique(input.urlParams);
    this.assertHeaderNamesUnique(input.headers);
    this.assertSchemaSize('inputSchema', input.inputSchema);
    this.assertSchemaSize('outputSchema', input.outputSchema);
    const serviceId = await this.assertOwnService(user, input.serviceId);
    const hooks = await this.assertHooks(user, input.hooks);

    if (await prisma.restEndpoint.findUnique({ where: { userId_slug: { userId: user.id, slug: input.slug } } })) {
      throw new ConflictException({
        message: 'Slug já usado',
        fields: { slug: 'Você já tem um endpoint REST com este slug' },
      });
    }

    const cleanHeaders = input.headers
      .filter((h) => h.name.trim())
      .map((h) => ({ name: h.name.trim(), value: h.value ?? '', secret: h.secret ?? true, ...(typeof h.template === 'string' ? { template: h.template } : {}) }));

    const ep = await prisma.$transaction(
      async (tx) => {
        const compiled = await compileRestReferences(tx, user.id, input.url, cleanHeaders, normalizedUrlParams);
        const created = await tx.restEndpoint.create({
          data: {
            userId: user.id,
            serviceId,
            useServiceAuth: input.useServiceAuth ?? true,
            slug: input.slug,
            name: input.name,
            description: input.description,
            method: input.method,
            url: input.url,
            headers: encryptEndpointHeaders(compiled.headers),
            urlParams: compiled.mappings as unknown as Prisma.InputJsonValue,
            inputSchema: input.inputSchema ? (input.inputSchema as Prisma.InputJsonValue) : undefined,
            outputSchema: input.outputSchema ? (input.outputSchema as Prisma.InputJsonValue) : undefined,
            timeoutMs: input.timeoutMs,
            responsePolicy: input.responsePolicy ?? NEW_ENDPOINT_RESPONSE_POLICY,
            hooks: hooks as unknown as Prisma.InputJsonValue,
            enabled: input.enabled,
          },
          include: serviceInclude,
        });
        await replaceRestReferences(tx, user.id, created.id, compiled.ids);
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ).catch((error) => this.referenceError(error));

    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
    return this.detail(ep);
  }

  async update(user: User, id: string, input: UpdateRestEndpointInput) {
    const ep = await this.owned(user, id);
    const data: Prisma.RestEndpointUncheckedUpdateInput = {};

    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;
    if (input.serviceId !== undefined) {
      data.serviceId = await this.assertOwnService(user, input.serviceId);
      try {
        await assertRestEndpointInstanceUnchanged(user.id, ep.serviceId, data.serviceId);
      } catch (err) {
        if (err instanceof RestApiDefinitionError) throw new BadRequestException(err.message);
        throw err;
      }
    }
    if (input.useServiceAuth !== undefined) data.useServiceAuth = input.useServiceAuth;
    if (input.hooks !== undefined) {
      const validatedHooks = await this.assertHooks(user, input.hooks, id);
      data.hooks = validatedHooks as unknown as Prisma.InputJsonValue;
    }
    if (input.method !== undefined) data.method = input.method;
    if (input.timeoutMs !== undefined) data.timeoutMs = input.timeoutMs;
    if (input.enabled !== undefined) data.enabled = input.enabled;
    if (input.responsePolicy !== undefined) data.responsePolicy = input.responsePolicy;
    if (input.url !== undefined && input.url !== ep.url && input.responsePolicy === undefined) data.responsePolicy = 'metadata_only';

    if (input.slug !== undefined && input.slug !== ep.slug) {
      this.assertSlug(input.slug);
      const clash = await prisma.restEndpoint.findUnique({ where: { userId_slug: { userId: user.id, slug: input.slug } } });
      if (clash) {
        throw new ConflictException({ message: 'Slug já usado', fields: { slug: 'Você já tem um endpoint REST com este slug' } });
      }
      data.slug = input.slug;
    }

    if (input.url !== undefined) {
      await this.assertUrl(input.url);
      data.url = input.url;
    }

    let normalizedInputUrlParams: UrlParamMapping[] | undefined;
    if (input.urlParams !== undefined) {
      normalizedInputUrlParams = this.assertUrlParamsUnique(input.urlParams);
      data.urlParams = normalizedInputUrlParams as unknown as Prisma.InputJsonValue;
    }

    if (input.inputSchema !== undefined) {
      this.assertSchemaSize('inputSchema', input.inputSchema);
      data.inputSchema = input.inputSchema === null ? Prisma.DbNull : (input.inputSchema as Prisma.InputJsonValue);
    }

    if (input.outputSchema !== undefined) {
      this.assertSchemaSize('outputSchema', input.outputSchema);
      data.outputSchema = input.outputSchema === null ? Prisma.DbNull : (input.outputSchema as Prisma.InputJsonValue);
    }

    let nextHeaders: (RestHeaderSecret & { template?: string })[] = decryptEndpointHeaders(ep.headers);
    if (input.headers !== undefined) {
      this.assertHeaderNamesUnique(input.headers);
      const current = nextHeaders;
      nextHeaders = input.headers
        .filter((h) => h.name.trim())
        .map((h) => {
          const name = h.name.trim();
          const prev = current.find((c) => c.name.toLowerCase() === name.toLowerCase());
          const secret = h.secret ?? prev?.secret ?? true;
          // Se o valor vier vazio e for segredo já salvo, preserva o valor guardado (RN-08).
          if (typeof h.template === 'string') return { name, value: h.value ?? '', secret, template: h.template };
          if (prev?.parts && h.template === null && !h.value) throw new BadRequestException('Informe o novo valor literal ou remova o header.');
          if (prev?.parts && h.template === undefined && secret && !h.value) return { ...prev, name };
          const value = h.value !== undefined && h.value !== '' ? h.value : secret ? (prev?.value ?? '') : (h.value ?? '');
          return { name, value, secret };
        });
    }

    const updated = await prisma.$transaction(
      async (tx) => {
        const compiled = await compileRestReferences(tx, user.id, input.url ?? ep.url, nextHeaders, normalizedInputUrlParams ?? parseUrlParams(ep.urlParams));
        const saved = await tx.restEndpoint.update({
          where: { id, userId: user.id, updatedAt: ep.updatedAt },
          data: {
            ...data,
            headers: encryptEndpointHeaders(compiled.headers),
            urlParams: compiled.mappings as unknown as Prisma.InputJsonValue,
          },
          include: serviceInclude,
        });
        await replaceRestReferences(tx, user.id, id, compiled.ids);
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ).catch((error) => this.referenceError(error));
    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
    return this.detail(updated);
  }

  async activateDrafts(user: User, serviceId: string | null) {
    await this.assertOwnService(user, serviceId);
    const result = await prisma.restEndpoint.updateMany({
      where: { userId: user.id, serviceId, enabled: false },
      data: { enabled: true },
    });
    try {
      await refreshUserBuiltinInstallations(user.id);
    } catch {
      throw new HttpException('Endpoints ativos. Repita a ação para atualizar o catálogo do conector REST.', 503);
    }
    return result;
  }

  async bulkSetEnabled(user: User, ids: string[], enabled: boolean) {
    const uniqueIds = [...new Set(ids)];
    const result = await prisma.restEndpoint.updateMany({
      where: { userId: user.id, id: { in: uniqueIds } },
      data: { enabled },
    });
    try {
      await refreshUserBuiltinInstallations(user.id);
    } catch {
      throw new HttpException(
        enabled
          ? 'Endpoints ativados. Repita a ação para atualizar o catálogo do conector REST.'
          : 'Endpoints desativados. Repita a ação para atualizar o catálogo do conector REST.',
        503,
      );
    }
    return { count: result.count, enabled };
  }

  async remove(user: User, id: string) {
    await this.owned(user, id);
    await prisma.restEndpoint.delete({ where: { id } });
    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
  }

  async test(user: User, id: string, input: RestCallInput) {
    const ep = await this.owned(user, id);
    const traceId = randomUUID();
    try {
      const result = await executeRestEndpoint(ep, input, undefined, { includeRawBody: true });
      if (result.code) this.logger.warn(JSON.stringify({ traceId, code: result.code }));
      return { ...result, traceId };
    } catch (err) {
      const safe = publicRestError(err, err instanceof RestValidationError);
      this.logger.warn(JSON.stringify({ traceId, code: safe.code }));
      const status = safe.code === 'REST_TIMEOUT' ? 504 : safe.code === 'UPSTREAM_ERROR' ? 502 : 400;
      throw new HttpException({ message: safe.error, code: safe.code, outcomeUnknown: safe.outcomeUnknown, traceId }, status);
    }
  }
}
