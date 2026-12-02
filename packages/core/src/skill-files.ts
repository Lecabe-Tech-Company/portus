import { createHash } from 'node:crypto';
import { open, type FileHandle } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fromFdPromise, type Entry, type ZipFile } from 'yauzl';
import type { SkillArtifact } from './skill-access';

export type SkillFileArtifact = Pick<SkillArtifact, 'filename' | 'sha256' | 'size'>;
export interface SkillFileMetadata { path: string; size: number; sha256: string }
export type SkillFileErrorCode = 'INVALID_PATH' | 'INVALID_PAGE' | 'NOT_FOUND' | 'AMBIGUOUS' | 'UNAVAILABLE' | 'BUSY';
export class SkillFileError extends Error {
  constructor(readonly code: SkillFileErrorCode, message: string) { super(message); }
}

const MiB = 1024 * 1024;
// Match the importer's 8,000 files and 200 MiB of payload. Allow for the generated
// JSON manifest and the ZIP's local and central directory headers on top.
const maxFiles = 8000;
const maxPayload = 200 * MiB;
const maxManifest = 20 * MiB;
const maxArchive = 272 * MiB;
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

// A stat on the open descriptor guards cache hits after a restore. Limit verified
// payloads by both bytes and count so interleaved readers can reuse large binaries.
const indexes = new Map<string, Index>();
const verifiedFiles = new Map<string, Buffer>();
let cachedBytes = 0;
let queued = 0;
let tail = Promise.resolve();

async function withArtifact<T>(artifact: SkillFileArtifact, use: (handle: FileHandle, key: string, index: Index) => Promise<T>) {
  if (!sha256Pattern.test(artifact.sha256) || artifact.filename !== artifact.sha256 + '.zip' ||
      !Number.isSafeInteger(artifact.size) || artifact.size < 1 || artifact.size > maxArchive) throw unavailable();
  if (queued >= 16) throw new SkillFileError('BUSY', 'O leitor de distribuições está ocupado. Tente novamente.');
  const filename = resolve(process.env.SKILL_ARTIFACT_DIR || '/var/lib/plugway/skills', artifact.filename);
  // Serialize inflation so simultaneous requests cannot each allocate 200 MiB.
  queued++;
  const result = tail.then(async () => {
    const handle = await open(filename, 'r');
    try {
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || stat.size !== BigInt(artifact.size)) throw unavailable();
      const key = JSON.stringify([filename, String(stat.dev), String(stat.ino), String(stat.ctimeNs), String(stat.mtimeNs)]);
      let index = indexes.get(key);
      if (!index) {
        await verifyArchive(handle, artifact);
        index = await readIndex(handle);
        if (indexes.size >= 2) indexes.delete(indexes.keys().next().value!);
        indexes.set(key, index);
      }
      return await use(handle, key, index);
    } finally {
      await handle.close();
    }
  });
  tail = result.then(() => {}, () => {});
  try { return await result; }
  catch (error) { throw error instanceof SkillFileError ? error : unavailable(); }
  finally { queued--; }
}

async function verifyArchive(handle: FileHandle, artifact: SkillFileArtifact) {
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

function openZip(handle: FileHandle) {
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

async function readIndex(handle: FileHandle): Promise<Index> {
  const zip = await openZip(handle);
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
  return withArtifact(artifact, async (_handle, _key, index) => {
    const total = index.files.length;
    const files = index.files.slice(offset, offset + limit).map(file => ({ ...file }));
    const nextOffset = offset + files.length < total ? offset + files.length : null;
    return { files, total, offset, nextOffset };
  });
}

async function withSkillFile<T>(artifact: SkillFileArtifact, path: string,
  use: (file: SkillFileMetadata, handle: FileHandle, key: string, index: Index) => T | Promise<T>) {
  const name = typeof path === 'string' && path.startsWith('./') ? path.slice(2) : path;
  if (!validPath(name)) throw new SkillFileError('INVALID_PATH', 'Use o caminho relativo exibido na lista de arquivos.');
  return withArtifact(artifact, async (handle, key, index) => {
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
    return use(file, handle, key, index);
  });
}

export function getSkillFileMetadata(artifact: SkillFileArtifact, path: string) {
  return withSkillFile(artifact, path, file => ({ ...file }));
}

export function getSkillFile(artifact: SkillFileArtifact, path: string) {
  return withSkillFile(artifact, path, async (file, handle, key, index) => {
    const cacheKey = key + '\n' + file.path;
    let bytes = verifiedFiles.get(cacheKey);
    if (bytes) {
      verifiedFiles.delete(cacheKey);
    } else {
      while (verifiedFiles.size >= 16 || cachedBytes + file.size > maxPayload) {
        const [oldest, data] = verifiedFiles.entries().next().value!;
        verifiedFiles.delete(oldest);
        cachedBytes -= data.length;
      }
      const verified = await readEntry(await openZip(handle), index.entries.get(file.path)!);
      if (verified.sha256 !== file.sha256) throw unavailable();
      bytes = verified.bytes;
      cachedBytes += file.size;
    }
    verifiedFiles.set(cacheKey, bytes);
    // Internal consumers only read this buffer; sharing it makes byte paging cheap.
    return { ...file, bytes };
  });
}
