import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  NetworkPolicyError,
  Prisma,
  SLUG_RE,
  SpecImportError,
  assertPublicEndpointUrl,
  assertPublicUrl,
  discoverApiSpecFromUrl,
  encryptEndpointHeaders,
  normalizeUrlParams,
  parseApiSpec,
  parsePublicUrl,
  prisma,
  refreshUserBuiltinInstallations,
  type HttpMethod,
  type RestHeaderSecret,
  type RestResponsePolicy,
  type UrlParamMapping,
  type User,
} from '@plugway/core';
import { previewOfficialRestPreset } from './official-rest-presets';

const MAX_SCHEMA_BYTES = 64 * 1024;
const SENSITIVE_HEADER_RE = /^(authorization|proxy-authorization|cookie|cookie2|x-api-key|api-key|x-auth-token|x-access-token|x-token|x-csrf-token)$/i;
const PLACEHOLDER_RE = /\{[A-Za-z0-9_.\-]+\}/g;
const JOB_TTL_MS = 15 * 60_000;
const MAX_CONCURRENT_JOBS_PER_USER = 2;
const MAX_REPORTED_FAILED_ITEMS = 200;

export type ImportPreviewInput =
  | { mode: 'url'; url: string; headers?: Record<string, string> }
  | { mode: 'document'; content: string }
  | { mode: 'official'; slug: string };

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

export type ImportJobStatus =
  | 'queued'
  | 'validating'
  | 'creating_service'
  | 'importing'
  | 'refreshing'
  | 'completed'
  | 'failed';

export interface ImportJobFailedItem {
  slug: string;
  name: string;
  method: HttpMethod;
  path: string;
  reason: string;
}

export interface ImportJobProgress {
  jobId: string;
  status: ImportJobStatus;
  phaseLabel: string;
  total: number;
  processed: number;
  created: number;
  failedCount: number;
  percent: number;
  currentSlug?: string;
  currentName?: string;
  service?: { id: string; slug: string; name: string } | null;
  error?: string;
  conflicts?: string[];
  failedItems?: ImportJobFailedItem[];
  startedAt: string;
  finishedAt?: string;
}

interface InternalImportJob {
  userId: string;
  state: ImportJobProgress;
  emitter: EventEmitter;
  updatedAt: number;
}

interface PreparedEndpoint {
  slug: string;
  name: string;
  description: string;
  method: HttpMethod;
  url: string;
  path: string;
  urlParams: UrlParamMapping[];
  inputSchema: Record<string, unknown> | null;
  outputSchema: Record<string, unknown> | null;
  timeoutMs: number;
}

interface ValidatedGlobalPlan {
  normalizedBaseUrl: string;
  verifiedOrigins: Set<string>;
  existingService: { id: string; slug: string; name: string } | null;
  createServiceData: {
    slug: string;
    name: string;
    description: string;
    baseUrl: string | null;
    docsUrl: string | null;
    sourceFormat: string | null;
  } | null;
  encryptedHeaders: string;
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

@Injectable()
export class RestImportService {
  private readonly jobs = new Map<string, InternalImportJob>();

  private pruneExpiredJobs() {
    const now = Date.now();
    for (const [id, job] of this.jobs.entries()) {
      const done = job.state.status === 'completed' || job.state.status === 'failed';
      if (done && now - job.updatedAt > JOB_TTL_MS) {
        job.emitter.removeAllListeners();
        this.jobs.delete(id);
      }
    }
  }

  private emitJobUpdate(job: InternalImportJob, patch: Partial<ImportJobProgress>) {
    job.state = { ...job.state, ...patch };
    job.updatedAt = Date.now();
    job.emitter.emit('update', { ...job.state });
  }

  async preview(user: User, input: ImportPreviewInput) {
    let previewResult;
    try {
      if (input.mode === 'url') {
        const discovered = await discoverApiSpecFromUrl(input.url, { headers: input.headers });
        previewResult = discovered.preview;
      } else if (input.mode === 'document') {
        previewResult = parseApiSpec(input.content);
      } else {
        previewResult = previewOfficialRestPreset(input.slug);
        if (!previewResult) throw new NotFoundException('API oficial não encontrada no catálogo.');
      }
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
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
      maxCommitOperations: null,
    };
  }

  /** Valida as pré-condições globais do lote (baseUrl, serviço e cabeçalhos compartilhados). */
  private async validateGlobalConfig(user: User, input: ImportCommitInput): Promise<ValidatedGlobalPlan> {
    if (!input.operations.length) {
      throw new BadRequestException({ message: 'Selecione ao menos um endpoint para importar.' });
    }

    // 1. Validar baseUrl (SSRF + formato)
    let normalizedBaseUrl: string;
    const verifiedOrigins = new Set<string>();
    try {
      const parsed = await assertPublicUrl(input.baseUrl.trim());
      normalizedBaseUrl = parsed.toString().replace(/\/+$/, '');
      verifiedOrigins.add(parsed.origin);
    } catch (err) {
      throw new BadRequestException({
        message: 'URL base inválida',
        fields: { baseUrl: (err as Error).message },
      });
    }

    // 2. Validar configuração de serviço (App)
    let existingService: { id: string; slug: string; name: string } | null = null;
    let createServiceData: ValidatedGlobalPlan['createServiceData'] = null;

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

    return {
      normalizedBaseUrl,
      verifiedOrigins,
      existingService,
      createServiceData,
      encryptedHeaders,
    };
  }

  /**
   * Valida cada operação individualmente (normalizando query params repetidos em `multiple: true`).
   * Em modo resiliente (fila assíncrona), erros de 1 endpoint são coletados em `failedItems` sem derrubar os demais.
   */
  private async prepareOperations(
    user: User,
    globalPlan: ValidatedGlobalPlan,
    operations: ImportCommitOperationInput[],
    options: { resilient: boolean; onProgress?: (checked: number, total: number, currentSlug?: string) => void },
  ): Promise<{ prepared: PreparedEndpoint[]; failedItems: ImportJobFailedItem[]; conflicts: string[] }> {
    // Pré-carregar slugs existentes no banco em lotes de 500 (RN-EVO-071: NUNCA sobrescrever)
    const candidateSlugs = [...new Set(operations.map((o) => o.slug.trim().toLowerCase()).filter(Boolean))];
    const existingDbSlugs = new Set<string>();
    for (let i = 0; i < candidateSlugs.length; i += 500) {
      const found = await prisma.restEndpoint.findMany({
        where: { userId: user.id, slug: { in: candidateSlugs.slice(i, i + 500) } },
        select: { slug: true },
      });
      for (const row of found) existingDbSlugs.add(row.slug);
    }

    const batchSlugs = new Set<string>();
    const prepared: PreparedEndpoint[] = [];
    const failedItems: ImportJobFailedItem[] = [];
    const conflicts: string[] = [];
    const total = operations.length;
    const progressStep = Math.max(25, Math.ceil(total / 8));

    const recordFailure = (op: ImportCommitOperationInput, slug: string, reason: string, isConflict = false) => {
      if (!options.resilient) {
        if (isConflict) {
          throw new ConflictException({ message: reason, conflicts: [slug] });
        }
        throw new BadRequestException({ message: reason });
      }
      if (isConflict) conflicts.push(slug);
      failedItems.push({
        slug: slug || op.slug,
        name: op.name.trim() || op.path,
        method: op.method,
        path: op.path,
        reason,
      });
    };

    for (let i = 0; i < total; i++) {
      const op = operations[i];
      const slug = op.slug.trim().toLowerCase();

      if (!SLUG_RE.test(slug)) {
        recordFailure(op, slug, `Slug inválido ("${slug}"). Use 2–40 letras minúsculas, números ou hífen.`);
        continue;
      }
      if (batchSlugs.has(slug)) {
        recordFailure(op, slug, `Slug duplicado no lote de importação ("${slug}").`);
        continue;
      }
      if (existingDbSlugs.has(slug)) {
        recordFailure(op, slug, `Slug "${slug}" já existe na sua conta (não sobrescrito).`, true);
        continue;
      }

      const finalUrl = joinBaseAndPath(globalPlan.normalizedBaseUrl, op.path);
      let urlError: string | null = null;
      try {
        const probe = assertNoHostPlaceholders(finalUrl);
        const parsed = parsePublicUrl(probe);
        if (!globalPlan.verifiedOrigins.has(parsed.origin)) {
          await assertPublicEndpointUrl(finalUrl);
          globalPlan.verifiedOrigins.add(parsed.origin);
        }
      } catch (err) {
        urlError = `URL inválida: ${(err as Error).message}`;
      }
      if (urlError) {
        recordFailure(op, slug, urlError);
        continue;
      }

      // Deduplica automaticamente query params repetidos (ex.: id[]=1&id[]=2 -> multiple: true, sourceKey: "id")
      const normalizedParams = normalizeUrlParams(op.urlParams);
      if (normalizedParams.length > 50) {
        recordFailure(op, slug, 'Endpoint excede o limite de 50 parâmetros de URL.');
        continue;
      }

      if (op.inputSchema && Buffer.byteLength(JSON.stringify(op.inputSchema)) > MAX_SCHEMA_BYTES) {
        recordFailure(op, slug, 'inputSchema excede o limite de 64 KB.');
        continue;
      }
      if (op.outputSchema && Buffer.byteLength(JSON.stringify(op.outputSchema)) > MAX_SCHEMA_BYTES) {
        recordFailure(op, slug, 'outputSchema excede o limite de 64 KB.');
        continue;
      }

      batchSlugs.add(slug);
      prepared.push({
        slug,
        name: op.name.trim(),
        description: op.description.trim(),
        method: op.method,
        url: finalUrl,
        path: op.path,
        urlParams: normalizedParams,
        inputSchema: op.inputSchema ?? null,
        outputSchema: op.outputSchema ?? null,
        timeoutMs: op.timeoutMs,
      });

      if (options.onProgress && ((i + 1) % progressStep === 0 || i + 1 === total)) {
        options.onProgress(i + 1, total, slug);
      }
    }

    return { prepared, failedItems, conflicts };
  }

  /** Commit síncrono (mantido para compatibilidade da API). */
  async commit(user: User, input: ImportCommitInput) {
    const globalPlan = await this.validateGlobalConfig(user, input);
    const { prepared } = await this.prepareOperations(user, globalPlan, input.operations, { resilient: false });

    const result = await prisma.$transaction(
      async (tx) => {
        let serviceRecord = globalPlan.existingService;
        if (globalPlan.createServiceData) {
          serviceRecord = await tx.restService.create({
            data: { userId: user.id, ...globalPlan.createServiceData },
            select: { id: true, slug: true, name: true },
          });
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
              headers: globalPlan.encryptedHeaders,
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
      },
      { timeout: 60_000 },
    );

    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
    return {
      service: result.service,
      createdCount: result.endpoints.length,
      endpoints: result.endpoints,
    };
  }

  /** Inicia uma importação assíncrona resiliente em background com progresso em tempo real via SSE. */
  startImportJob(user: User, input: ImportCommitInput): { jobId: string; status: ImportJobStatus; total: number } {
    this.pruneExpiredJobs();

    if (!input.operations.length) {
      throw new BadRequestException({ message: 'Selecione ao menos um endpoint para importar.' });
    }

    let activeForUser = 0;
    for (const job of this.jobs.values()) {
      if (job.userId === user.id && job.state.status !== 'completed' && job.state.status !== 'failed') {
        activeForUser++;
      }
    }
    if (activeForUser >= MAX_CONCURRENT_JOBS_PER_USER) {
      throw new ConflictException({
        message: 'Você já possui importações em andamento. Aguarde a conclusão antes de iniciar outra.',
      });
    }

    const jobId = randomUUID();
    const total = input.operations.length;
    const emitter = new EventEmitter();
    emitter.setMaxListeners(20);

    const internalJob: InternalImportJob = {
      userId: user.id,
      emitter,
      updatedAt: Date.now(),
      state: {
        jobId,
        status: 'queued',
        phaseLabel: 'Importação na fila...',
        total,
        processed: 0,
        created: 0,
        failedCount: 0,
        percent: 0,
        startedAt: new Date().toISOString(),
      },
    };
    this.jobs.set(jobId, internalJob);

    setImmediate(() => {
      void this.runImportJob(internalJob, user, input);
    });

    return { jobId, status: 'queued', total };
  }

  getImportJob(userId: string, jobId: string): ImportJobProgress {
    this.pruneExpiredJobs();
    const job = this.jobs.get(jobId);
    if (!job || job.userId !== userId) {
      throw new NotFoundException('Importação não encontrada ou expirada.');
    }
    return { ...job.state };
  }

  subscribeImportJob(
    userId: string,
    jobId: string,
    listener: (progress: ImportJobProgress) => void,
  ): { initial: ImportJobProgress; unsubscribe: () => void } {
    this.pruneExpiredJobs();
    const job = this.jobs.get(jobId);
    if (!job || job.userId !== userId) {
      throw new NotFoundException('Importação não encontrada ou expirada.');
    }
    const initial = { ...job.state };
    if (initial.status === 'completed' || initial.status === 'failed') {
      return { initial, unsubscribe: () => undefined };
    }
    job.emitter.on('update', listener);
    return {
      initial,
      unsubscribe: () => {
        job.emitter.off('update', listener);
      },
    };
  }

  private async runImportJob(job: InternalImportJob, user: User, input: ImportCommitInput) {
    let createdServiceId: string | null = null;
    const failedItems: ImportJobFailedItem[] = [];
    const conflicts: string[] = [];

    try {
      const total = input.operations.length;
      this.emitJobUpdate(job, {
        status: 'validating',
        phaseLabel: `Validando ${total} endpoint${total === 1 ? '' : 's'}...`,
        percent: 2,
      });

      const globalPlan = await this.validateGlobalConfig(user, input);
      const prep = await this.prepareOperations(user, globalPlan, input.operations, {
        resilient: true,
        onProgress: (checked, totalOps, slug) => {
          const pct = Math.min(20, Math.max(3, Math.round((checked / totalOps) * 20)));
          this.emitJobUpdate(job, {
            status: 'validating',
            phaseLabel: `Validando endpoints (${checked}/${totalOps})...`,
            percent: pct,
            currentSlug: slug,
          });
        },
      });

      failedItems.push(...prep.failedItems);
      conflicts.push(...prep.conflicts);

      if (prep.prepared.length === 0) {
        const firstReason = failedItems[0]?.reason ?? 'Nenhum endpoint válido para importar.';
        this.emitJobUpdate(job, {
          status: 'failed',
          phaseLabel: 'Nenhum endpoint pôde ser importado',
          processed: total,
          created: 0,
          failedCount: failedItems.length,
          percent: 100,
          error: failedItems.length === 1 ? firstReason : `${failedItems.length} endpoints falharam na validação. Primeiro erro: ${firstReason}`,
          ...(conflicts.length ? { conflicts } : {}),
          failedItems: failedItems.slice(0, MAX_REPORTED_FAILED_ITEMS),
          finishedAt: new Date().toISOString(),
        });
        return;
      }

      let serviceRecord = globalPlan.existingService;
      if (globalPlan.createServiceData) {
        this.emitJobUpdate(job, {
          status: 'creating_service',
          phaseLabel: `Criando serviço "${globalPlan.createServiceData.name}"...`,
          failedCount: failedItems.length,
          percent: 22,
        });
        const createdSvc = await prisma.restService.create({
          data: { userId: user.id, ...globalPlan.createServiceData },
          select: { id: true, slug: true, name: true },
        });
        serviceRecord = createdSvc;
        createdServiceId = createdSvc.id;
      }

      // Inserir em lotes com fallback por item caso um lote específico falhe (um endpoint com erro nunca derruba a fila!)
      const chunkSize = Math.max(1, Math.min(20, Math.ceil(prep.prepared.length / 15)));
      let importedCount = 0;

      const toRowData = (op: PreparedEndpoint) => ({
        userId: user.id,
        serviceId: serviceRecord?.id ?? null,
        slug: op.slug,
        name: op.name,
        description: op.description,
        method: op.method,
        url: op.url,
        headers: globalPlan.encryptedHeaders,
        urlParams: op.urlParams as unknown as Prisma.InputJsonValue,
        inputSchema: op.inputSchema ? (op.inputSchema as Prisma.InputJsonValue) : undefined,
        outputSchema: op.outputSchema ? (op.outputSchema as Prisma.InputJsonValue) : undefined,
        timeoutMs: op.timeoutMs,
        responsePolicy: input.responsePolicy ?? 'metadata_only',
        enabled: input.enabled,
      });

      for (let i = 0; i < prep.prepared.length; i += chunkSize) {
        const chunk = prep.prepared.slice(i, i + chunkSize);
        const lastOp = chunk[chunk.length - 1];

        try {
          await prisma.restEndpoint.createMany({
            data: chunk.map(toRowData),
          });
          importedCount += chunk.length;
        } catch {
          // Fallback isolado por endpoint: salva todos os válidos do lote e registra apenas os que falharam
          for (const op of chunk) {
            try {
              await prisma.restEndpoint.create({ data: toRowData(op) });
              importedCount++;
            } catch (epErr) {
              const isUnique = epErr instanceof Prisma.PrismaClientKnownRequestError && epErr.code === 'P2002';
              if (isUnique) conflicts.push(op.slug);
              failedItems.push({
                slug: op.slug,
                name: op.name,
                method: op.method,
                path: op.path,
                reason: isUnique
                  ? `Slug "${op.slug}" já existe na sua conta (não sobrescrito).`
                  : 'Não foi possível salvar este endpoint no banco de dados.',
              });
            }
          }
        }

        const processed = importedCount + failedItems.length;
        const pct = 25 + Math.round((Math.min(processed, total) / total) * 70);

        this.emitJobUpdate(job, {
          status: 'importing',
          phaseLabel: `Importando endpoints (${importedCount} criados${failedItems.length ? `, ${failedItems.length} com erro` : ''} de ${total})...`,
          processed,
          created: importedCount,
          failedCount: failedItems.length,
          percent: Math.min(95, pct),
          currentSlug: lastOp?.slug,
          currentName: lastOp?.name,
          service: serviceRecord,
        });
      }

      if (importedCount === 0 && createdServiceId) {
        await prisma.restService.deleteMany({ where: { id: createdServiceId, userId: user.id } }).catch(() => undefined);
        const firstReason = failedItems[0]?.reason ?? 'Nenhum endpoint pôde ser salvo.';
        this.emitJobUpdate(job, {
          status: 'failed',
          phaseLabel: 'Falha na importação',
          processed: total,
          created: 0,
          failedCount: failedItems.length,
          percent: 100,
          error: firstReason,
          ...(conflicts.length ? { conflicts } : {}),
          failedItems: failedItems.slice(0, MAX_REPORTED_FAILED_ITEMS),
          finishedAt: new Date().toISOString(),
        });
        return;
      }

      this.emitJobUpdate(job, {
        status: 'refreshing',
        phaseLabel: 'Atualizando integrações MCP...',
        processed: total,
        created: importedCount,
        failedCount: failedItems.length,
        percent: 97,
        service: serviceRecord,
      });

      await refreshUserBuiltinInstallations(user.id).catch(() => undefined);

      this.emitJobUpdate(job, {
        status: 'completed',
        phaseLabel:
          failedItems.length > 0
            ? `Importação concluída (${importedCount} importados, ${failedItems.length} ignorado${failedItems.length === 1 ? '' : 's'})`
            : 'Importação concluída!',
        processed: total,
        created: importedCount,
        failedCount: failedItems.length,
        percent: 100,
        service: serviceRecord,
        ...(conflicts.length ? { conflicts } : {}),
        ...(failedItems.length ? { failedItems: failedItems.slice(0, MAX_REPORTED_FAILED_ITEMS) } : {}),
        finishedAt: new Date().toISOString(),
      });
    } catch (err) {
      if (createdServiceId) {
        await prisma.restService.deleteMany({ where: { id: createdServiceId, userId: user.id } }).catch(() => undefined);
      }

      const responseObj =
        err && typeof err === 'object' && 'getResponse' in err && typeof (err as { getResponse: () => unknown }).getResponse === 'function'
          ? ((err as { getResponse: () => unknown }).getResponse() as Record<string, unknown> | string)
          : null;
      const message =
        typeof responseObj === 'string'
          ? responseObj
          : typeof responseObj?.message === 'string'
            ? responseObj.message
            : err instanceof Error
              ? err.message
              : 'Erro inesperado durante a importação.';
      const errConflicts = Array.isArray(responseObj && typeof responseObj === 'object' ? responseObj.conflicts : null)
        ? ((responseObj as Record<string, unknown>).conflicts as string[])
        : conflicts;

      this.emitJobUpdate(job, {
        status: 'failed',
        phaseLabel: 'Falha na importação',
        failedCount: failedItems.length,
        error: message,
        ...(errConflicts?.length ? { conflicts: errConflicts } : {}),
        ...(failedItems.length ? { failedItems: failedItems.slice(0, MAX_REPORTED_FAILED_ITEMS) } : {}),
        finishedAt: new Date().toISOString(),
      });
    }
  }
}
