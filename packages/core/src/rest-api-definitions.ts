import { Prisma, prisma, type HttpMethod } from './db';
import { assertPublicUrl, parsePublicUrl } from './net';
import { encryptEndpointHeaders, normalizeUrlParams, type UrlParamMapping } from './rest';
import { NEW_ENDPOINT_RESPONSE_POLICY } from './rest-safety';
import { SLUG_RE } from './templates';

const CREDENTIAL_PARAM = /token|secret|password|credential|authorization|api.?key|signature/i;

export class RestApiDefinitionError extends Error {
  constructor(message: string, readonly conflict = false) { super(message); }
}

export async function assertRestEndpointInstanceUnchanged(userId: string, previous: string | null, next: string | null) {
  if (previous === next) return;
  const ids = [previous, next].filter((id): id is string => id !== null);
  if (await prisma.restService.count({ where: { userId, id: { in: ids }, definitionId: { not: null } } })) {
    throw new RestApiDefinitionError('Crie um novo endpoint para usar outra instância sem reaproveitar as permissões do endpoint atual.');
  }
}

export interface RestApiDefinitionInput {
  name: string;
  slug: string;
  description?: string;
  baseUrl?: string | null;
  docsUrl?: string | null;
  sourceFormat?: string | null;
  headerFields: { name: string; prefix?: string }[];
  operations: {
    slug: string;
    name: string;
    description: string;
    method: HttpMethod;
    path: string;
    urlParams: UrlParamMapping[];
    inputSchema?: Record<string, unknown> | null;
    outputSchema?: Record<string, unknown> | null;
    timeoutMs: number;
  }[];
}

export function definitionPublicUrl(raw: string) {
  try {
    return parsePublicUrl(raw);
  } catch {
    throw new RestApiDefinitionError('Informe uma URL HTTP ou HTTPS válida.');
  }
}

export function definitionBaseUrl(raw: string) {
  const url = definitionPublicUrl(raw);
  if (url.search || url.hash) throw new RestApiDefinitionError('A URL base deve conter somente a origem e o caminho.');
  return url.href.replace(/\/+$/, '');
}

export async function saveRestApiDefinition(userId: string, input: RestApiDefinitionInput) {
  if (!SLUG_RE.test(input.slug)) throw new RestApiDefinitionError('Informe um slug válido para a configuração.');
  if (!input.operations.length) throw new RestApiDefinitionError('Selecione pelo menos um endpoint.');
  const baseUrl = input.baseUrl ? definitionBaseUrl(input.baseUrl) : null;
  const docs = input.docsUrl ? definitionPublicUrl(input.docsUrl) : null;
  if (docs) {
    for (const key of [...docs.searchParams.keys()]) {
      if (CREDENTIAL_PARAM.test(key)) docs.searchParams.delete(key);
    }
  }
  const slugs = new Set<string>();
  const operations = input.operations.map(op => {
    if (!SLUG_RE.test(op.slug) || slugs.has(op.slug)) {
      throw new RestApiDefinitionError('Cada endpoint precisa de um slug válido e único no modelo.');
    }
    slugs.add(op.slug);
    const rawPath = op.path || '/';
    const path = baseUrl && rawPath.startsWith(baseUrl + '/') ? rawPath.slice(baseUrl.length) : rawPath;
    if (!path.startsWith('/') || path.startsWith('//') || /[?#\\\\]/.test(path)) {
      throw new RestApiDefinitionError(`Use um caminho relativo, sem query ou fragmento, em "${op.name}".`);
    }
    definitionPublicUrl('https://definition.invalid' + path.replace(/\{[A-Za-z0-9_.-]+\}/g, 'param'));
    if ([op.inputSchema, op.outputSchema].some(schema => schema && Buffer.byteLength(JSON.stringify(schema)) > 65536)) {
      throw new RestApiDefinitionError(`O schema de "${op.name}" excede 64 KB.`);
    }
    const urlParams = normalizeUrlParams(op.urlParams.map(({ variableName, variableRef, valueParts, ...mapping }) => ({
      ...mapping,
      // Dados fixos de autenticação e valores ocultos pertencem à instância.
      ...(mapping.hidden || CREDENTIAL_PARAM.test(mapping.name)
        ? { defaultValue: '', hidden: false }
        : {}),
    })));
    if (urlParams.length > 50) throw new RestApiDefinitionError(`"${op.name}" excede 50 parâmetros.`);
    const { slug, name, description, method, inputSchema, outputSchema, timeoutMs } = op;
    return { slug, name, description, method, path, urlParams, inputSchema: inputSchema ?? null, outputSchema: outputSchema ?? null, timeoutMs };
  });
  const fields = [...new Map(input.headerFields.filter(field => /^[A-Za-z0-9-]{1,100}$/.test(field.name))
    .map(field => [field.name.toLowerCase(), field])).values()].slice(0, 30);
  try {
    return await prisma.restApiDefinition.create({
      data: {
        userId, slug: input.slug, name: input.name, description: input.description,
        baseUrl, docsUrl: docs?.href ?? null, sourceFormat: input.sourceFormat || null, operations: operations as Prisma.InputJsonValue, headerFields: fields,
      },
      select: { id: true, name: true, slug: true, description: true, baseUrl: true, docsUrl: true, sourceFormat: true },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new RestApiDefinitionError('Já existe uma configuração de API com esse slug.', true);
    }
    throw err;
  }
}

export async function instantiateRestApiDefinition(userId: string, id: string, input: { name: string; slug: string; baseUrl?: string }) {
  const definition = await prisma.restApiDefinition.findUnique({ where: { userId_id: { userId, id } } });
  if (!definition) throw new RestApiDefinitionError('Configuração de API não encontrada.');
  if (!SLUG_RE.test(input.slug)) throw new RestApiDefinitionError('Informe um slug válido para a instância.');
  const rawBaseUrl = input.baseUrl || definition.baseUrl;
  if (!rawBaseUrl) throw new RestApiDefinitionError('Informe a URL base da instância.');
  let baseUrl: string;
  try {
    baseUrl = definitionBaseUrl(rawBaseUrl);
    await assertPublicUrl(baseUrl);
  } catch {
    throw new RestApiDefinitionError('A URL base da instância precisa apontar para um destino público permitido.');
  }
  const operations = definition.operations as unknown as RestApiDefinitionInput['operations'];
  const prefix = input.slug.slice(0, 24);
  const headers = encryptEndpointHeaders([]);
  try {
    return await prisma.$transaction(async tx => {
      const service = await tx.restService.create({
        data: {
          userId, definitionId: id, slug: input.slug, name: input.name, baseUrl,
          description: definition.description, docsUrl: definition.docsUrl, sourceFormat: definition.sourceFormat,
        },
        select: { id: true, name: true, slug: true },
      });

      const used = new Set<string>();
      const existing = await tx.restEndpoint.findMany({
        where: { userId, slug: { startsWith: prefix + '-' } }, select: { slug: true },
      });
      for (const { slug } of existing) used.add(slug);

      const endpoints = operations.map(({ path, slug, inputSchema, outputSchema, ...op }) => {
        const stem = `${prefix}-${slug}`;
        let candidate = stem.slice(0, 40);
        for (let index = 2; used.has(candidate); index++) {
          const suffix = '-' + index;
          candidate = stem.slice(0, 40 - suffix.length) + suffix;
        }
        used.add(candidate);
        return {
          ...op, userId, serviceId: service.id, slug: candidate,
          url: baseUrl + path, enabled: false, headers, responsePolicy: NEW_ENDPOINT_RESPONSE_POLICY,
          inputSchema: inputSchema ? inputSchema as Prisma.InputJsonValue : undefined,
          outputSchema: outputSchema ? outputSchema as Prisma.InputJsonValue : undefined,
        };
      });
      await tx.restEndpoint.createMany({ data: endpoints });
      return service;
    }, { timeout: 30_000 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new RestApiDefinitionError('O slug da instância está em uso ou outro cadastro ocorreu ao mesmo tempo. Confira as instâncias e tente novamente.', true);
    }
    throw err;
  }
}
