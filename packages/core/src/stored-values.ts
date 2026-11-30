import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import { encryptBound, decryptBound } from './crypto';
import { prisma, Prisma, type PrismaClient, type StoredValueKind } from './db';
import { parsePublicUrl, isPrivateIp, resolvePublicDestination, type ResolvedDestination } from './net';
import { abortable } from './rest-safety';

const MAX_VALUE_BYTES = 8192;
const MAX_ORIGINS = 50;
const ORIGIN_TIMEOUT_MS = 5000;
const NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/;

const MESSAGES = {
  STORED_VALUE_INVALID: 'Dados de Secret ou Variable inválidos.',
  STORED_VALUE_NOT_FOUND: 'Secret ou Variable não encontrado.',
  STORED_VALUE_NAME_CONFLICT: 'Nome já utilizado nesta conta.',
  STORED_VALUE_REVISION_CONFLICT: 'Valor alterado. Atualize os dados e tente novamente.',
  STORED_VALUE_IN_USE: 'Valor está em uso por um ou mais endpoints.',
  STORED_VALUE_ORIGIN_INVALID: 'Origem HTTPS inválida ou não pública.',
  STORED_VALUE_ORIGIN_DENIED: 'Destino não autorizado para o secret.',
  STORED_VALUE_TYPE_MISMATCH: 'Tipo de referência incompatível.',
  STORED_VALUE_UNAVAILABLE: 'Não foi possível acessar o valor armazenado.',
} as const;

export type StoredValueErrorCode = keyof typeof MESSAGES;
export class StoredValueError extends Error {
  constructor(readonly code: StoredValueErrorCode) {
    super(MESSAGES[code]);
    this.name = 'StoredValueError';
  }
}
function fail(code: StoredValueErrorCode): never { throw new StoredValueError(code); }
function safeError(error: unknown): never {
  if (error instanceof StoredValueError) throw error;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    fail('STORED_VALUE_NAME_CONFLICT');
  }
  fail('STORED_VALUE_UNAVAILABLE');
}

const kindSchema = z.enum(['secret', 'variable']);
const createSchema = z.object({
  name: z.string().regex(NAME_RE),
  kind: kindSchema,
  description: z.string().max(500).default(''),
  value: z.string(),
  allowedOrigins: z.array(z.string().max(512)).max(MAX_ORIGINS).optional(),
}).strict();
const updateSchema = z.object({
  revision: z.number().int().min(1).max(2147483647),
  description: z.string().max(500).optional(),
  value: z.string().optional(),
  allowedOrigins: z.array(z.string().max(512)).max(MAX_ORIGINS).optional(),
}).strict();
const revisionSchema = z.number().int().min(1).max(2147483647);

export type CreateStoredValueInput = z.input<typeof createSchema>;
export type UpdateStoredValueInput = z.input<typeof updateSchema>;

function assertIdentifier(value: string) {
  if (typeof value !== 'string' || !value || value.length > 128 || /[\u0000-\u0020\u007f]/.test(value)) {
    fail('STORED_VALUE_INVALID');
  }
}
function assertText(value: string, limit: number) {
  if (Buffer.byteLength(value, 'utf8') > limit || value.includes('\0') || Buffer.from(value, 'utf8').toString('utf8') !== value) {
    fail('STORED_VALUE_INVALID');
  }
}
function assertValue(kind: StoredValueKind, value: string) {
  assertText(value, MAX_VALUE_BYTES);
  if (kind === 'secret' && (!value.trim() || /[\u0000-\u001f\u007f]/.test(value))) fail('STORED_VALUE_INVALID');
}
function assertDescription(value: string) { assertText(value, 2000); }

type OriginResolver = typeof resolvePublicDestination;

/** Normalize exact HTTPS authority, without doing DNS or accepting path syntax. */
export function canonicalStoredOrigin(raw: string): string {
  try {
    if (typeof raw !== 'string' || raw.length > 512 || !/^https:\/\/[^/?#]+\/?$/i.test(raw) || /[%*]/.test(raw)) {
      fail('STORED_VALUE_ORIGIN_INVALID');
    }
    const url = parsePublicUrl(raw);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || !host || url.port === '0') {
      fail('STORED_VALUE_ORIGIN_INVALID');
    }
    if (isIP(host)) {
      if (isPrivateIp(host)) fail('STORED_VALUE_ORIGIN_INVALID');
    } else {
      const labels = host.split('.');
      if (host.length > 253 || labels.length < 2 ||
          labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
          /(?:^|\.)(localhost|local|internal|lan|home|onion)$/.test(host)) {
        fail('STORED_VALUE_ORIGIN_INVALID');
      }
    }
    return url.origin;
  } catch {
    fail('STORED_VALUE_ORIGIN_INVALID');
  }
}

async function publicDestination(raw: string, resolve: OriginResolver, signal: AbortSignal): Promise<ResolvedDestination> {
  signal.throwIfAborted();
  const destination = await abortable(resolve(raw), signal);
  signal.throwIfAborted();
  if (destination.local || isIP(destination.address) !== destination.family ||
      isPrivateIp(destination.address) || destination.url.origin !== new URL(raw).origin) {
    fail('STORED_VALUE_ORIGIN_INVALID');
  }
  return destination;
}

function canonicalOrigins(kind: StoredValueKind, raw: string[] | undefined): string[] {
  if (kind === 'variable') {
    if (raw && raw.length !== 0) fail('STORED_VALUE_INVALID');
    return [];
  }
  if (!raw || raw.length < 1 || raw.length > MAX_ORIGINS) fail('STORED_VALUE_ORIGIN_INVALID');
  const origins = raw.map(canonicalStoredOrigin);
  if (new Set(origins).size !== origins.length) fail('STORED_VALUE_ORIGIN_INVALID');
  return origins;
}
async function checkedOrigins(kind: StoredValueKind, raw: string[] | undefined, resolve: OriginResolver): Promise<string[]> {
  const origins = canonicalOrigins(kind, raw);
  if (origins.length === 0) return origins;
  const signal = AbortSignal.timeout(ORIGIN_TIMEOUT_MS);
  try {
    await Promise.all(origins.map(origin => publicDestination(origin, resolve, signal)));
    return origins;
  } catch {
    fail('STORED_VALUE_ORIGIN_INVALID');
  }
}

const metadataSelect = {
  id: true, name: true, kind: true, description: true, allowedOrigins: true,
  revision: true, createdAt: true, updatedAt: true, value: true,
} satisfies Prisma.StoredValueSelect;
type MetadataRow = Prisma.StoredValueGetPayload<{ select: typeof metadataSelect }>;
export interface StoredValueMetadata {
  id: string;
  name: string;
  kind: StoredValueKind;
  description: string;
  allowedOrigins: string[];
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  valueSet: boolean;
  value?: string;
}
function metadata(row: MetadataRow): StoredValueMetadata {
  return {
    id: row.id, name: row.name, kind: row.kind, description: row.description,
    allowedOrigins: [...row.allowedOrigins], revision: row.revision,
    createdAt: row.createdAt, updatedAt: row.updatedAt, valueSet: true,
    ...(row.kind === 'variable' && row.value !== null ? { value: row.value } : {}),
  };
}
function context(row: { userId: string; id: string; name: string }): string {
  return JSON.stringify(['plugway:stored-value:v1', row.userId, row.id, row.name, 'secret']);
}

type ResolveInput =
  | { userId: string; id: string; kind: 'variable'; signal?: AbortSignal }
  | { userId: string; id: string; kind: 'secret'; destinationUrl: string; signal?: AbortSignal };
export type ResolvedStoredValue = {
  kind: StoredValueKind;
  value: string;
  revision: number;
  destination?: ResolvedDestination;
};

/**
 * Internal store only. Trusted callers supply the authenticated userId separately.
 * A resolver injection is for deterministic tests; the singleton uses E1 policy.
 */
export class StoredValueStore {
  constructor(private readonly db: PrismaClient = prisma, private readonly resolve: OriginResolver = resolvePublicDestination) {}

  async create(userId: string, input: CreateStoredValueInput): Promise<StoredValueMetadata> {
    assertIdentifier(userId);
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) fail('STORED_VALUE_INVALID');
    const { name, kind, description, value, allowedOrigins } = parsed.data;
    assertValue(kind, value);
    assertDescription(description);
    const origins = await checkedOrigins(kind, allowedOrigins, this.resolve);
    const id = randomUUID();
    try {
      const row = await this.db.storedValue.create({
        data: {
          id, userId, name, kind, description, allowedOrigins: origins,
          ciphertext: kind === 'secret' ? encryptBound(value, context({ id, userId, name })) : null,
          value: kind === 'variable' ? value : null,
        },
        select: metadataSelect,
      });
      return metadata(row);
    } catch (error) { safeError(error); }
  }

  async list(userId: string, kind?: StoredValueKind): Promise<StoredValueMetadata[]> {
    assertIdentifier(userId);
    if (kind !== undefined && !kindSchema.safeParse(kind).success) fail('STORED_VALUE_INVALID');
    try {
      const rows = await this.db.storedValue.findMany({
        where: { userId, ...(kind ? { kind } : {}) }, orderBy: { name: 'asc' }, select: metadataSelect,
      });
      return rows.map(metadata);
    } catch (error) { safeError(error); }
  }

  async get(userId: string, id: string): Promise<StoredValueMetadata> {
    assertIdentifier(userId); assertIdentifier(id);
    try {
      const row = await this.db.storedValue.findUnique({ where: { userId_id: { userId, id } }, select: metadataSelect });
      if (!row) fail('STORED_VALUE_NOT_FOUND');
      return metadata(row);
    } catch (error) { safeError(error); }
  }

  async update(userId: string, id: string, input: UpdateStoredValueInput): Promise<StoredValueMetadata> {
    assertIdentifier(userId); assertIdentifier(id);
    const parsed = updateSchema.safeParse(input);
    if (!parsed.success) fail('STORED_VALUE_INVALID');
    const { revision, description, value, allowedOrigins } = parsed.data;
    if (description === undefined && value === undefined && allowedOrigins === undefined) fail('STORED_VALUE_INVALID');
    try {
      const existing = await this.get(userId, id);
      if (existing.revision !== revision) fail('STORED_VALUE_REVISION_CONFLICT');
      if (value !== undefined) assertValue(existing.kind, value);
      if (description !== undefined) assertDescription(description);
      const origins = allowedOrigins === undefined ? undefined : await checkedOrigins(existing.kind, allowedOrigins, this.resolve);
      const data: Prisma.StoredValueUpdateManyMutationInput = { revision: { increment: 1 } };
      if (description !== undefined) data.description = description;
      if (origins !== undefined) data.allowedOrigins = origins;
      if (value !== undefined) {
        if (existing.kind === 'secret') data.ciphertext = encryptBound(value, context({ userId, id, name: existing.name }));
        else data.value = value;
      }
      return await this.db.$transaction(async tx => {
        const changed = await tx.storedValue.updateMany({ where: { userId, id, revision }, data });
        if (changed.count !== 1) {
          const found = await tx.storedValue.findUnique({ where: { userId_id: { userId, id } }, select: { id: true } });
          fail(found ? 'STORED_VALUE_REVISION_CONFLICT' : 'STORED_VALUE_NOT_FOUND');
        }
        const row = await tx.storedValue.findUniqueOrThrow({ where: { userId_id: { userId, id } }, select: metadataSelect });
        return metadata(row);
      });
    } catch (error) { safeError(error); }
  }

  async remove(userId: string, id: string, revision: number): Promise<void> {
    assertIdentifier(userId); assertIdentifier(id);
    if (!revisionSchema.safeParse(revision).success) fail('STORED_VALUE_INVALID');
    try {
      await this.db.$transaction(async tx => {
        const current = await tx.storedValue.findUnique({ where: { userId_id: { userId, id } }, select: { revision: true } });
        if (!current) fail('STORED_VALUE_NOT_FOUND');
        if (current.revision !== revision) fail('STORED_VALUE_REVISION_CONFLICT');
        if (await tx.restEndpointStoredValueRef.count({ where: { userId, storedValueId: id } })) fail('STORED_VALUE_IN_USE');
        const deleted = await tx.storedValue.deleteMany({ where: { userId, id, revision } });
        if (deleted.count !== 1) {
          const found = await tx.storedValue.findUnique({ where: { userId_id: { userId, id } }, select: { id: true } });
          fail(found ? 'STORED_VALUE_REVISION_CONFLICT' : 'STORED_VALUE_NOT_FOUND');
        }
      });
    } catch (error) {
      if (error instanceof StoredValueError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') fail('STORED_VALUE_IN_USE');
      // A deferred FK can fail at commit in different Prisma error wrappers.
      // Do not propagate a raw error; recheck only this tenant's references.
      let referenced = false;
      try {
        referenced = (await this.db.restEndpointStoredValueRef.count({ where: { userId, storedValueId: id } })) > 0;
      } catch { /* remain unavailable */ }
      if (referenced) fail('STORED_VALUE_IN_USE');
      safeError(error);
    }
  }

  /** Internal only: caller must use a compiled/authorized reference, not agent-supplied IDs. */
  async resolveValue(input: ResolveInput): Promise<ResolvedStoredValue> {
    assertIdentifier(input.userId); assertIdentifier(input.id);
    if (!kindSchema.safeParse(input.kind).success) fail('STORED_VALUE_INVALID');
    const deadline = AbortSignal.timeout(ORIGIN_TIMEOUT_MS);
    const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
    try {
      signal.throwIfAborted();
      const row = await abortable(this.db.storedValue.findUnique({
        where: { userId_id: { userId: input.userId, id: input.id } },
        select: { id: true, userId: true, name: true, kind: true, revision: true, allowedOrigins: true, ciphertext: true, value: true },
      }), signal);
      if (!row) fail('STORED_VALUE_NOT_FOUND');
      if (row.kind !== input.kind) fail('STORED_VALUE_TYPE_MISMATCH');
      if (input.kind === 'variable') {
        if (row.value === null || row.ciphertext !== null) fail('STORED_VALUE_UNAVAILABLE');
        assertValue('variable', row.value);
        signal.throwIfAborted();
        return { kind: 'variable', value: row.value, revision: row.revision };
      }
      let url: URL;
      try {
        url = parsePublicUrl(input.destinationUrl);
        if (url.protocol !== 'https:' || canonicalStoredOrigin(url.origin) !== url.origin) fail('STORED_VALUE_ORIGIN_DENIED');
        const canonical = canonicalOrigins('secret', row.allowedOrigins);
        if (canonical.some((origin, i) => origin !== row.allowedOrigins[i]) || !canonical.includes(url.origin)) {
          fail('STORED_VALUE_ORIGIN_DENIED');
        }
      } catch { fail('STORED_VALUE_ORIGIN_DENIED'); }
      let destination: ResolvedDestination;
      try {
        destination = await publicDestination(url.toString(), this.resolve, signal);
      } catch { fail('STORED_VALUE_ORIGIN_DENIED'); }
      // Origin and public-IP policy passed before any plaintext is recovered.
      signal.throwIfAborted();
      if (!row.ciphertext || row.value !== null) fail('STORED_VALUE_UNAVAILABLE');
      const value = decryptBound(row.ciphertext, context(row));
      assertValue('secret', value);
      signal.throwIfAborted();
      return { kind: 'secret', value, revision: row.revision, destination };
    } catch (error) { safeError(error); }
  }
}

// The raw resolver is deliberately absent from the root package facade.
export const storedValueStore = new StoredValueStore();
export const createStoredValue = (userId: string, input: CreateStoredValueInput) => storedValueStore.create(userId, input);
export const listStoredValues = (userId: string, kind?: StoredValueKind) => storedValueStore.list(userId, kind);
export const getStoredValue = (userId: string, id: string) => storedValueStore.get(userId, id);
export const updateStoredValue = (userId: string, id: string, input: UpdateStoredValueInput) => storedValueStore.update(userId, id, input);
export const removeStoredValue = (userId: string, id: string, revision: number) => storedValueStore.remove(userId, id, revision);
