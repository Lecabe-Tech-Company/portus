import { createHash } from 'node:crypto';
import { open, type FileHandle } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import {
  fromFdPromise, fromRandomAccessReaderPromise, RandomAccessReader, type Entry, type ZipFile,
} from 'yauzl';
import type { SkillArtifact } from './skill-access';
import {
  getSkillObjectRange, getSkillObjectRangeStream, getSkillObjectStream, headSkillObject, isSkillR2Enabled,
} from './skill-storage';

export type SkillFileArtifact = Pick<SkillArtifact, 'filename' | 'sha256' | 'size' | 'manifestSha256'>;
export interface SkillFileMetadata { path: string; size: number; sha256: string }
export type SkillFileErrorCode = 'INVALID_PATH' | 'INVALID_PAGE' | 'NOT_FOUND' | 'AMBIGUOUS' | 'UNAVAILABLE' | 'BUSY';
export class SkillFileError extends Error {
  constructor(readonly code: SkillFileErrorCode, message: string) { super(message); }
}

const MiB = 1024 * 1024;
// Match the importer's 8,000 files and 1.5 GiB of payload. Allow for the generated
// JSON manifest and the ZIP's local and central directory headers on top.
const maxFiles = 8000;
const maxPayload = 1536 * MiB;
const maxManifest = 20 * MiB;
const maxArchive = 1600 * MiB;
const maxCacheBytes = 200 * MiB;
const r2ForwardWindowBytes = 64 * 1024;
const r2TailWindowBytes = 256 * 1024;
const manifestPath = '.plugway-manifest.json';
const sha256Pattern = /^[a-f0-9]{64}$/;
function unavailable() {
  return new SkillFileError('UNAVAILABLE', 'A distribuição está indisponível ou falhou na verificação de integridade.');
}

function validPath(path: string) {
  return typeof path === 'string' && path.length > 0 && path.length <= 650 &&
    !/[<>:"\\|?*\x00-\x1f\x7f]/.test(path) &&
    path.split('/').every(part => part.length > 0 && part.length <= 255 && part !== '.' && part !== '..');
}

interface Index {
  files: SkillFileMetadata[];
  entries: Map<string, Entry>;
}

class R2RandomAccessReader extends RandomAccessReader {
  private window: { start: number; data: Buffer } | null = null;
  constructor(
    private readonly filename: string,
    private readonly totalSize: number,
    private readonly tailWindowBytes = r2ForwardWindowBytes,
  ) {
    super();
  }
  override _readStreamForRange(start: number, end: number): Readable {
    const length = end - start;
    if (length <= 0) return Readable.from([]);
    if (this.window && start >= this.window.start && end <= this.window.start + this.window.data.length) {
      const offset = start - this.window.start;
      return Readable.from([this.window.data.subarray(offset, offset + length)]);
    }
    const out = new PassThrough();
    const tailFetch = end >= this.totalSize - 65536 && start >= Math.max(0, this.totalSize - this.tailWindowBytes);
    const maxWindow = tailFetch ? this.tailWindowBytes : r2ForwardWindowBytes;
    if (length <= maxWindow) {
      const fetchStart = tailFetch ? Math.max(0, this.totalSize - this.tailWindowBytes) : start;
      const fetchEnd = Math.min(this.totalSize, fetchStart + maxWindow);
      void getSkillObjectRange(this.filename, fetchStart, fetchEnd - 1).then(
        data => {
          this.window = { start: fetchStart, data };
          const offset = start - fetchStart;
          if (!out.destroyed) out.end(data.subarray(offset, offset + length));
        },
        err => {
          if (!out.destroyed) out.destroy(err instanceof Error ? err : new Error('R2 range read failed'));
        },
      );
    } else {
      void getSkillObjectRangeStream(this.filename, start, end - 1).then(
        stream => {
          if (out.destroyed) { stream.destroy(); return; }
          stream.on('error', err => { if (!out.destroyed) out.destroy(err); });
          stream.pipe(out);
        },
        err => {
          if (!out.destroyed) out.destroy(err instanceof Error ? err : new Error('R2 range stream failed'));
        },
      );
    }
    return out;
  }
}

// A stat on the open descriptor (or R2 ETag) guards cache hits after a restore. Limit
// verified payloads by both bytes and count so interleaved readers can reuse large binaries.
const indexes = new Map<string, Index>();
const verifiedFiles = new Map<string, Buffer>();
let cachedBytes = 0;
let queued = 0;
let tail = Promise.resolve();

async function withLocalArtifact<T>(
  artifact: SkillFileArtifact,
  use: (openZip: () => Promise<ZipFile>, key: string, index: Index) => Promise<T>,
) {
  const filename = resolve(process.env.SKILL_ARTIFACT_DIR || '/var/lib/plugway/skills', artifact.filename);
  const handle = await open(filename, 'r');
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.size !== BigInt(artifact.size)) throw unavailable();
    const key = JSON.stringify([
      filename, String(stat.dev), String(stat.ino), String(stat.ctimeNs), String(stat.mtimeNs), artifact.manifestSha256 ?? '',
    ]);
    const openZip = () => openLocalZip(handle);
    let index = indexes.get(key);
    if (!index) {
      await verifyLocalArchive(handle, artifact);
      index = await readIndex(openZip, artifact.manifestSha256);
      if (indexes.size >= 2) indexes.delete(indexes.keys().next().value!);
      indexes.set(key, index);
    }
    return await use(openZip, key, index);
  } finally {
    await handle.close();
  }
}

async function withRemoteArtifact<T>(
  artifact: SkillFileArtifact,
  head: { size: number; etag: string },
  use: (openZip: () => Promise<ZipFile>, key: string, index: Index) => Promise<T>,
) {
  if (head.size !== artifact.size) throw unavailable();
  const key = JSON.stringify([
    'r2', process.env.SKILL_R2_ENDPOINT ?? '', process.env.SKILL_R2_BUCKET ?? '', process.env.SKILL_R2_PREFIX ?? '',
    artifact.filename, head.etag, artifact.size, artifact.manifestSha256 ?? '',
  ]);
  let index = indexes.get(key);
  const reader = new R2RandomAccessReader(artifact.filename, artifact.size, index ? r2ForwardWindowBytes : r2TailWindowBytes);
  const openZip = () => fromRandomAccessReaderPromise(reader, artifact.size, { autoClose: false, strictFileNames: true });
  if (!index) {
    if (!artifact.manifestSha256) await verifyRemoteArchive(artifact);
    index = await readIndex(openZip, artifact.manifestSha256);
    if (indexes.size >= 2) indexes.delete(indexes.keys().next().value!);
    indexes.set(key, index);
  }
  return await use(openZip, key, index);
}

async function withArtifact<T>(
  artifact: SkillFileArtifact,
  use: (openZip: () => Promise<ZipFile>, key: string, index: Index) => Promise<T>,
) {
  if (!sha256Pattern.test(artifact.sha256) || artifact.filename !== artifact.sha256 + '.zip' ||
      !Number.isSafeInteger(artifact.size) || artifact.size < 1 || artifact.size > maxArchive ||
      (artifact.manifestSha256 !== undefined && !sha256Pattern.test(artifact.manifestSha256))) {
    throw unavailable();
  }
  if (queued >= 16) throw new SkillFileError('BUSY', 'O leitor de distribuições está ocupado. Tente novamente.');
  // Serialize inflation so simultaneous requests cannot each allocate 200 MiB.
  queued++;
  const result = tail.then(async () => {
    if (isSkillR2Enabled()) {
      const head = await headSkillObject(artifact.filename);
      if (head) return await withRemoteArtifact(artifact, head, use);
    }
    return await withLocalArtifact(artifact, use);
  });
  tail = result.then(() => {}, () => {});
  try { return await result; }
  catch (error) { throw error instanceof SkillFileError ? error : unavailable(); }
  finally { queued--; }
}

async function verifyLocalArchive(handle: FileHandle, artifact: SkillFileArtifact) {
  const hash = createHash('sha256');
  const chunk = Buffer.allocUnsafe(256 * 1024);
  let offset = 0;
  while (offset < artifact.size) {
    const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, artifact.size - offset), offset);
    if (!bytesRead) throw unavailable();
    hash.update(chunk.subarray(0, bytesRead));
    offset += bytesRead;
  }
  if (hash.digest('hex') !== artifact.sha256) throw unavailable();
}

async function verifyRemoteArchive(artifact: SkillFileArtifact) {
  const remote = await getSkillObjectStream(artifact.filename);
  if (!remote || remote.size !== artifact.size) throw unavailable();
  const hash = createHash('sha256');
  let total = 0;
  try {
    for await (const chunk of remote.stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > artifact.size) throw unavailable();
      hash.update(buf);
    }
  } finally {
    if (!remote.stream.destroyed) remote.stream.destroy();
  }
  if (total !== artifact.size || hash.digest('hex') !== artifact.sha256) throw unavailable();
}

function openLocalZip(handle: FileHandle) {
  // The request owns and closes the descriptor, also on parser errors.
  return fromFdPromise(handle.fd, { autoClose: false, strictFileNames: true });
}

async function readEntry(zip: ZipFile, entry: Entry) {
  const bytes = Buffer.allocUnsafe(entry.uncompressedSize);
  const stream = await zip.openReadStreamPromise(entry);
  const hash = createHash('sha256');
  let offset = 0;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk) || offset + chunk.length > bytes.length) throw unavailable();
    chunk.copy(bytes, offset);
    hash.update(chunk);
    offset += chunk.length;
  }
  if (offset !== bytes.length) throw unavailable();
  return { bytes, sha256: hash.digest('hex') };
}

async function readIndex(openZip: () => Promise<ZipFile>, expectedManifestSha256?: string): Promise<Index> {
  const zip = await openZip();
  if (zip.entryCount < 1 || zip.entryCount > maxFiles + 1) throw unavailable();
  const entries = new Map<string, Entry>();
  let total = 0;
  for await (const entry of zip.eachEntry()) {
    const { fileName, uncompressedSize } = entry;
    if (!validPath(fileName) || entries.has(fileName) || !entry.canDecodeFileData() ||
        !Number.isSafeInteger(uncompressedSize) || uncompressedSize < 0 ||
        entry.fileCommentLength > 0 || entry.extraFieldLength > 1024) throw unavailable();
    if (fileName === manifestPath) {
      if (uncompressedSize > maxManifest) throw unavailable();
    } else {
      total += uncompressedSize;
      if (total > maxPayload) throw unavailable();
    }
    entries.set(fileName, entry);
  }
  const manifestEntry = entries.get(manifestPath);
  if (!manifestEntry) throw unavailable();
  const manifest = await readEntry(zip, manifestEntry);
  if (expectedManifestSha256 && manifest.sha256 !== expectedManifestSha256) throw unavailable();
  const rows: unknown = JSON.parse(manifest.bytes.toString('utf8')).files;
  if (!Array.isArray(rows) || rows.length !== entries.size - 1) throw unavailable();
  const seen = new Set<string>([manifestPath]);
  const files: SkillFileMetadata[] = [{ path: manifestPath, size: manifest.bytes.length, sha256: manifest.sha256 }];
  for (const row of rows) {
    if (!row || !validPath(row.path) || seen.has(row.path) || typeof row.sha256 !== 'string' ||
        !sha256Pattern.test(row.sha256) || !entries.has(row.path) || entries.get(row.path)!.uncompressedSize !== row.size) {
      throw unavailable();
    }
    seen.add(row.path);
    files.push({ path: row.path, size: row.size, sha256: row.sha256 });
  }
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { files, entries };
}

export async function listSkillFiles(artifact: SkillFileArtifact, { offset = 0, limit = 50 }: { offset?: number; limit?: number } = {}) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new SkillFileError('INVALID_PAGE', 'Use offset inteiro a partir de zero e limit entre 1 e 100.');
  }
  return withArtifact(artifact, async (_openZip, _key, index) => {
    const total = index.files.length;
    const files = index.files.slice(offset, offset + limit).map(file => ({ ...file }));
    const nextOffset = offset + files.length < total ? offset + files.length : null;
    return { files, total, offset, nextOffset };
  });
}

async function withSkillFile<T>(artifact: SkillFileArtifact, path: string,
  use: (file: SkillFileMetadata, openZip: () => Promise<ZipFile>, key: string, index: Index) => T | Promise<T>) {
  const name = typeof path === 'string' && path.startsWith('./') ? path.slice(2) : path;
  if (!validPath(name)) throw new SkillFileError('INVALID_PATH', 'Use o caminho relativo exibido na lista de arquivos.');
  return withArtifact(artifact, async (openZip, key, index) => {
    let file = index.files.find(item => item.path === name);
    if (!file && !name.includes('/')) {
      const suffix = '/' + name;
      const matches = index.files.filter(item => item.path.endsWith(suffix));
      if (matches.length > 1) {
        throw new SkillFileError('AMBIGUOUS', 'Nome ambíguo. Use o caminho completo listado, como ' +
          matches.slice(0, 3).map(item => item.path).join(', ') + '.');
      }
      file = matches[0];
    }
    if (!file) throw new SkillFileError('NOT_FOUND', 'Arquivo não encontrado nesta distribuição.');
    return use(file, openZip, key, index);
  });
}

export function getSkillFileMetadata(artifact: SkillFileArtifact, path: string) {
  return withSkillFile(artifact, path, file => ({ ...file }));
}

export function getSkillFile(artifact: SkillFileArtifact, path: string) {
  return withSkillFile(artifact, path, async (file, openZip, key, index) => {
    const cacheKey = key + '\n' + file.path;
    let bytes = verifiedFiles.get(cacheKey);
    if (bytes) {
      verifiedFiles.delete(cacheKey);
      verifiedFiles.set(cacheKey, bytes);
    } else {
      const verified = await readEntry(await openZip(), index.entries.get(file.path)!);
      if (verified.sha256 !== file.sha256) throw unavailable();
      bytes = verified.bytes;
      if (file.size <= maxCacheBytes) {
        while (verifiedFiles.size > 0 && (verifiedFiles.size >= 16 || cachedBytes + file.size > maxCacheBytes)) {
          const [oldest, data] = verifiedFiles.entries().next().value!;
          verifiedFiles.delete(oldest);
          cachedBytes -= data.length;
        }
        verifiedFiles.set(cacheKey, bytes);
        cachedBytes += file.size;
      }
    }
    // Internal consumers only read this buffer; sharing it makes byte paging cheap.
    return { ...file, bytes };
  });
}
