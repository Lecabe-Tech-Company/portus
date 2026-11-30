import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  MAX_COMMIT_OPERATIONS,
  NetworkPolicyError,
  Prisma,
  SLUG_RE,
  SpecImportError,
  assertPublicEndpointUrl,
  assertPublicUrl,
  discoverApiSpecFromUrl,
  encryptEndpointHeaders,
  parseApiSpec,
  prisma,
  refreshUserBuiltinInstallations,
  type HttpMethod,
  type RestHeaderSecret,
  type RestResponsePolicy,
  type UrlParamMapping,
  type User,
} from '@plugway/core';

const MAX_SCHEMA_BYTES = 64 * 1024;
const SENSITIVE_HEADER_RE = /^(authorization|proxy-authorization|cookie|cookie2|x-api-key|api-key|x-auth-token|x-access-token|x-token|x-csrf-token)$/i;

export type ImportPreviewInput =
  | { mode: 'url'; url: string; headers?: Record<string, string> }
  | { mode: 'document'; content: string };

export interface ImportCommitOperationInput {
  slug: string;
  name: string;
  description: string;
  method: HttpMethod;
  path: string;
  urlParams: UrlParamMapping[];
  inputSchema?: Record<string, unknown> | null;
  outputSchema?: Record<string, unknown> | null;
  timeoutMs: number;
}

export interface ImportCommitInput {
  service: {
    mode: 'none' | 'existing' | 'create';
    existingId?: string;
    create?: {
      name: string;
      slug: string;
      description?: string;
      baseUrl?: string | null;
      docsUrl?: string | null;
      sourceFormat?: string | null;
    };
  };
  baseUrl: string;
  enabled: boolean;
  responsePolicy: RestResponsePolicy;
  sharedHeaders: { name: string; value?: string; secret?: boolean }[];
  operations: ImportCommitOperationInput[];
}

function joinBaseAndPath(baseUrl: string, rawPath: string): string {
  const trimmedPath = rawPath.trim();
  if (/^https?:\/\//i.test(trimmedPath)) return trimmedPath;
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmedPath || trimmedPath === '/') return cleanBase;
  const suffix = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;
  return `${cleanBase}${suffix}`;
}

@Injectable()
export class RestImportService {
  async preview(user: User, input: ImportPreviewInput) {
    let previewResult;
    try {
      if (input.mode === 'url') {
        const discovered = await discoverApiSpecFromUrl(input.url, { headers: input.headers });
        previewResult = discovered.preview;
      } else {
        previewResult = parseApiSpec(input.content);
      }
    } catch (err) {
      if (err instanceof SpecImportError) {
        throw new BadRequestException({ message: err.message, code: err.code });
      }
      if (err instanceof NetworkPolicyError) {
        throw new BadRequestException({ message: err.message, code: err.code });
      }
      throw new BadRequestException({ message: 'Não foi possível analisar a especificação da API.', code: 'SPEC_PARSE_FAILED' });
    }

    const [existingEndpoints, matchedService] = await Promise.all([
      prisma.restEndpoint.findMany({ where: { userId: user.id }, select: { slug: true } }),
      prisma.restService.findUnique({
        where: { userId_slug: { userId: user.id, slug: previewResult.serviceSuggestion.slug } },
        select: { id: true, slug: true, name: true, baseUrl: true },
      }),
    ]);

    const existingSlugs = new Set(existingEndpoints.map((e) => e.slug));
    const operations = previewResult.operations.map((op) => ({
      ...op,
      slugConflict: existingSlugs.has(op.slug),
    }));

    return {
      ...previewResult,
      operations,
      matchedService,
      maxCommitOperations: MAX_COMMIT_OPERATIONS,
    };
  }

  async commit(user: User, input: ImportCommitInput) {
    if (!input.operations.length) {
      throw new BadRequestException({ message: 'Selecione ao menos um endpoint para importar.' });
    }
    if (input.operations.length > MAX_COMMIT_OPERATIONS) {
      throw new BadRequestException({
        message: `É possível importar no máximo ${MAX_COMMIT_OPERATIONS} endpoints por vez.`,
      });
    }

    // 1. Validar baseUrl (SSRF + formato)
    let normalizedBaseUrl: string;
    try {
      const parsed = await assertPublicUrl(input.baseUrl.trim());
      normalizedBaseUrl = parsed.toString().replace(/\/+$/, '');
    } catch (err) {
      throw new BadRequestException({
        message: 'URL base inválida',
        fields: { baseUrl: (err as Error).message },
      });
    }

    // 2. Validar configuração de serviço (App)
    let existingService: { id: string; slug: string; name: string } | null = null;
    let createServiceData: {
      slug: string;
      name: string;
      description: string;
      baseUrl: string | null;
      docsUrl: string | null;
      sourceFormat: string | null;
    } | null = null;

    if (input.service.mode === 'existing') {
      if (!input.service.existingId) {
        throw new BadRequestException({ message: 'Selecione um serviço existente.', fields: { service: 'Obrigatório' } });
      }
      const found = await prisma.restService.findFirst({
        where: { id: input.service.existingId, userId: user.id },
        select: { id: true, slug: true, name: true },
      });
      if (!found) throw new NotFoundException('Serviço não encontrado');
      existingService = found;
    } else if (input.service.mode === 'create') {
      const cfg = input.service.create;
      if (!cfg) {
        throw new BadRequestException({ message: 'Informe os dados do novo serviço.' });
      }
      if (!SLUG_RE.test(cfg.slug)) {
        throw new BadRequestException({
          message: 'Slug do serviço inválido',
          fields: { 'service.slug': 'Use 2–40 letras minúsculas, números ou hífen' },
        });
      }
      const clash = await prisma.restService.findUnique({
        where: { userId_slug: { userId: user.id, slug: cfg.slug } },
      });
      if (clash) {
        throw new ConflictException({
          message: 'Slug do serviço já usado',
          fields: { 'service.slug': 'Você já tem um serviço com este slug' },
        });
      }
      let docsUrl: string | null = null;
      if (cfg.docsUrl?.trim()) {
        try {
          docsUrl = (await assertPublicUrl(cfg.docsUrl.trim())).toString();
        } catch (err) {
          throw new BadRequestException({ message: 'URL de documentação inválida', fields: { 'service.docsUrl': (err as Error).message } });
        }
      }
      createServiceData = {
        slug: cfg.slug,
        name: cfg.name.trim(),
        description: (cfg.description ?? '').trim(),
        baseUrl: normalizedBaseUrl,
        docsUrl,
        sourceFormat: cfg.sourceFormat?.trim() || null,
      };
    }

    // 3. Validar cabeçalhos compartilhados (nunca duplicados; headers sensíveis sempre secret: true)
    const seenHeaders = new Set<string>();
    const cleanHeaders: RestHeaderSecret[] = [];
    for (const h of input.sharedHeaders) {
      const name = h.name.trim();
      if (!name) continue;
      const lower = name.toLowerCase();
      if (seenHeaders.has(lower)) {
        throw new BadRequestException({ message: `Cabeçalho compartilhado duplicado: ${name}` });
      }
      seenHeaders.add(lower);
      cleanHeaders.push({
        name,
        value: h.value ?? '',
        secret: (h.secret ?? true) || SENSITIVE_HEADER_RE.test(name),
      });
    }
    const encryptedHeaders = encryptEndpointHeaders(cleanHeaders);

    // 4. Validar todas as operações (slugs, URLs, urlParams, schemas) antes de persistir
    const batchSlugs = new Set<string>();
    const prepared: {
      slug: string;
      name: string;
      description: string;
      method: HttpMethod;
      url: string;
      urlParams: UrlParamMapping[];
      inputSchema: Record<string, unknown> | null;
      outputSchema: Record<string, unknown> | null;
      timeoutMs: number;
    }[] = [];

    for (const op of input.operations) {
      const slug = op.slug.trim().toLowerCase();
      if (!SLUG_RE.test(slug)) {
        throw new BadRequestException({
          message: `Slug inválido: "${slug}"`,
          fields: { slug: 'Use 2–40 letras minúsculas, números ou hífen' },
        });
      }
      if (batchSlugs.has(slug)) {
        throw new BadRequestException({ message: `Slug duplicado no lote de importação: "${slug}"` });
      }
      batchSlugs.add(slug);

      const finalUrl = joinBaseAndPath(normalizedBaseUrl, op.path);
      try {
        await assertPublicEndpointUrl(finalUrl);
      } catch (err) {
        throw new BadRequestException({
          message: `URL inválida no endpoint "${slug}": ${(err as Error).message}`,
        });
      }

      // Validar unicidade dos urlParams
      const seenParams = new Set<string>();
      for (const p of op.urlParams) {
        const key = `${p.in}:${p.name}`;
        if (seenParams.has(key)) {
          throw new BadRequestException({ message: `Parâmetro "${p.name}" (${p.in}) duplicado no endpoint "${slug}".` });
        }
        seenParams.add(key);
      }

      if (op.inputSchema && Buffer.byteLength(JSON.stringify(op.inputSchema)) > MAX_SCHEMA_BYTES) {
        throw new BadRequestException({ message: `inputSchema do endpoint "${slug}" excede 64 KB.` });
      }
      if (op.outputSchema && Buffer.byteLength(JSON.stringify(op.outputSchema)) > MAX_SCHEMA_BYTES) {
        throw new BadRequestException({ message: `outputSchema do endpoint "${slug}" excede 64 KB.` });
      }

      prepared.push({
        slug,
        name: op.name.trim(),
        description: op.description.trim(),
        method: op.method,
        url: finalUrl,
        urlParams: op.urlParams,
        inputSchema: op.inputSchema ?? null,
        outputSchema: op.outputSchema ?? null,
        timeoutMs: op.timeoutMs,
      });
    }

    // 5. Checar colisões de slug contra endpoints existentes (RN-EVO-071: NUNCA sobrescrever)
    const collisions = await prisma.restEndpoint.findMany({
      where: { userId: user.id, slug: { in: [...batchSlugs] } },
      select: { slug: true },
    });
    if (collisions.length) {
      const slugs = collisions.map((c) => c.slug);
      throw new ConflictException({
        message: `Os seguintes slugs já existem e não podem ser sobrescritos: ${slugs.join(', ')}`,
        conflicts: slugs,
      });
    }

    // 6. Persistir atomicamente em transação
    const result = await prisma.$transaction(async (tx) => {
      let serviceRecord = existingService;
      if (createServiceData) {
        const createdSvc = await tx.restService.create({
          data: {
            userId: user.id,
            ...createServiceData,
          },
          select: { id: true, slug: true, name: true },
        });
        serviceRecord = createdSvc;
      }

      const createdEndpoints: { id: string; slug: string; name: string; method: HttpMethod; enabled: boolean }[] = [];
      for (const op of prepared) {
        const ep = await tx.restEndpoint.create({
          data: {
            userId: user.id,
            serviceId: serviceRecord?.id ?? null,
            slug: op.slug,
            name: op.name,
            description: op.description,
            method: op.method,
            url: op.url,
            headers: encryptedHeaders,
            urlParams: op.urlParams as unknown as Prisma.InputJsonValue,
            inputSchema: op.inputSchema ? (op.inputSchema as Prisma.InputJsonValue) : undefined,
            outputSchema: op.outputSchema ? (op.outputSchema as Prisma.InputJsonValue) : undefined,
            timeoutMs: op.timeoutMs,
            responsePolicy: input.responsePolicy ?? 'metadata_only',
            enabled: input.enabled,
          },
          select: { id: true, slug: true, name: true, method: true, enabled: true },
        });
        createdEndpoints.push(ep);
      }

      return { service: serviceRecord, endpoints: createdEndpoints };
    });

    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
    return {
      service: result.service,
      createdCount: result.endpoints.length,
      endpoints: result.endpoints,
    };
  }
}
