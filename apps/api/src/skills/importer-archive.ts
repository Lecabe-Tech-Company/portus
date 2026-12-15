import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { crc32, createDeflateRaw, createGunzip, deflateRaw } from 'node:zlib';
import { extract } from 'tar-stream';

export class SkillImportError extends Error {}
export type SourceFile =
  | { data: Buffer; mode: number; filePath?: undefined; size?: number; sha256?: string }
  | { filePath: string; size: number; sha256: string; mode: number; data?: undefined };
export type Files = Map<string, SourceFile>;

const MiB = 1024 * 1024;
export const MAX_REPO_DOWNLOAD_MIB = 1536;
export const MAX_TAR_UNCOMPRESSED_BYTES = 2048 * MiB;
export const MAX_BUNDLE_BYTES = 1536 * MiB;
export const MAX_SINGLE_FILE_BYTES = 128 * MiB;
export const MAX_FILES = 8000;
export const MAX_EMPTY_FILES = 256;

const DEFLATE_MEM_THRESHOLD = 16 * MiB;
const DOS_TIME_2000_01_01 = 0x0000;
const DOS_DATE_2000_01_01 = 0x2821; // ((2000 - 1980) << 9) | (1 << 5) | 1
const ZIP_UTF8_FLAG = 0x0800;
const ZIP_VERSION_NEEDED = 20;
const ZIP_VERSION_MADE_UNIX = 0x0314; // Unix + ZIP 2.0
const INCOMPRESSIBLE_EXT = /\.(?:mp4|m4v|mov|webm|mkv|avi|mp3|m4a|aac|ogg|opus|flac|png|jpe?g|gif|webp|avif|woff2?|zip|gz|tgz|bz2|xz|zst|7z|br|pdf)$/i;
const deflateRawAsync = promisify(deflateRaw);

export const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export const fileSize = (f: SourceFile): number => (f.data ? f.data.length : f.size);
export const fileSha256 = (f: SourceFile): string => f.sha256 ?? digest(f.data!);
export const readSourceFile = (f: SourceFile): Promise<Buffer> => (f.data ? Promise.resolve(f.data) : readFile(f.filePath));

// Archives are also extracted on Windows, where alternate streams, reserved names and case aliases are special.
export function checkPath(path: string) {
  if (!path || path.length > 650 || path.split('/').some(s => !s || s.length > 255 || s === '.' || s === '..' ||
    /[<>:"\\|?*\x00-\x1f\x7f]|[. ]$/.test(s) || /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(s))) {
    throw new SkillImportError('A distribuição contém um caminho de arquivo inválido.');
  }
}

async function writeAll(handle: FileHandle, data: Buffer) {
  let offset = 0;
  while (offset < data.length) {
    const { bytesWritten } = await handle.write(data, offset, data.length - offset);
    offset += bytesWritten;
  }
}

/** Retain regular files only, strip the single outer directory used by npm/GitHub. Streams to stageDir when provided. */
export async function readTar(input: Buffer | Readable, select: (p: string) => boolean = () => true, stageDir?: string): Promise<Files> {
  const result: Files = new Map();
  const tar = extract();
  let total = 0, entries = 0, stagedId = 0;
  let wrapper: string | undefined;
  let pipelineError: unknown;
  const source = Buffer.isBuffer(input) ? Readable.from([input]) : input;
  const budget = new Transform({ transform(chunk, _encoding, cb) {
    total += chunk.length;
    cb(total > MAX_TAR_UNCOMPRESSED_BYTES ? new SkillImportError('Distribuição descompactada excede 2 GiB.') : null, chunk);
  } });
  const stream = pipeline(source, createGunzip(), budget, tar);
  // Observe errors immediately if the reader below is waiting on an entry.
  void stream.catch(err => { pipelineError = err; });
  try {
    for await (const entry of tar) {
      const { name, size = 0, type, mode = 0o644 } = entry.header;
      if (++entries > 25000 || size > MAX_SINGLE_FILE_BYTES || !/^[^/\\]+(?:\/|$)/.test(name)) {
        throw new SkillImportError('Arquivo de distribuição fora dos limites.');
      }
      const slash = name.indexOf('/');
      const root = slash < 0 ? name : name.slice(0, slash);
      if (wrapper === undefined) { checkPath(root); wrapper = root; }
      if (root !== wrapper || ((slash < 0 || slash === name.length - 1) && type !== 'directory')) {
        throw new SkillImportError('Tarball deve possuir uma única pasta raiz.');
      }
      const path = slash < 0 ? '' : name.slice(slash + 1).replace(/\/$/, '');
      const keep = !!path && select(path) && type !== 'directory';
      if (keep) {
        checkPath(path);
        if (type !== 'file' || result.has(path)) throw new SkillImportError('Tipo de arquivo ou entrada duplicada não suportada.');
      }
      if (keep && stageDir) {
        const target = join(stageDir, String(++stagedId));
        const out = await open(target, 'w', 0o600);
        const hash = createHash('sha256');
        let written = 0;
        try {
          for await (const chunk of entry) {
            if (!Buffer.isBuffer(chunk)) throw new SkillImportError('Bloco de distribuição inválido.');
            written += chunk.length;
            if (written > MAX_SINGLE_FILE_BYTES) throw new SkillImportError('Arquivo de distribuição fora dos limites.');
            hash.update(chunk);
            await writeAll(out, chunk);
          }
        } finally {
          await out.close();
        }
        result.set(path, { filePath: target, size: written, sha256: hash.digest('hex'), mode });
      } else {
        const chunks: Buffer[] = [];
        let written = 0;
        for await (const chunk of entry) if (keep) {
          if (!Buffer.isBuffer(chunk)) throw new SkillImportError('Bloco de distribuição inválido.');
          written += chunk.length;
          if (written > MAX_SINGLE_FILE_BYTES) throw new SkillImportError('Arquivo de distribuição fora dos limites.');
          chunks.push(chunk);
        }
        if (keep) result.set(path, { data: Buffer.concat(chunks, written), mode });
      }
    }
    await stream;
    if (!wrapper) throw new SkillImportError('Tarball sem pasta raiz.');
  } catch (error) {
    tar.destroy();
    if (!Buffer.isBuffer(input) && !input.destroyed) input.destroy();
    if (error instanceof SkillImportError) throw error;
    if (pipelineError instanceof SkillImportError) throw pipelineError;
    throw new SkillImportError('Tarball inválido ou incompleto.');
  }
  return result;
}

async function streamFileCrc32(filePath: string): Promise<number> {
  let value = 0;
  for await (const chunk of createReadStream(filePath, { highWaterMark: 64 * 1024 })) {
    value = crc32(chunk as Buffer, value);
  }
  return value >>> 0;
}

async function deflateFileToTemp(srcPath: string, dstPath: string): Promise<{ crc: number; compressedSize: number }> {
  let value = 0;
  const crcTap = new Transform({
    transform(chunk, _encoding, cb) {
      value = crc32(chunk as Buffer, value);
      cb(null, chunk);
    },
  });
  await pipeline(createReadStream(srcPath, { highWaterMark: 64 * 1024 }), crcTap, createDeflateRaw(), createWriteStream(dstPath, { mode: 0o600 }));
  const info = await stat(dstPath);
  return { crc: value >>> 0, compressedSize: info.size };
}

interface CentralRecord {
  nameBytes: Buffer;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  externalAttr: number;
  localOffset: number;
}

export async function saveBundle(files: Files, directory: string, sourcePath?: string) {
  let totalBytes = 0, empty = 0;
  for (const f of files.values()) {
    const size = fileSize(f);
    totalBytes += size;
    if (!size) empty++;
  }
  if (files.size > MAX_FILES || empty > MAX_EMPTY_FILES || totalBytes > MAX_BUNDLE_BYTES) {
    throw new SkillImportError('Distribuição excede o limite de arquivos ou bytes.');
  }
  const logical = new Map<string, string>();
  const manifest: {path: string; sha256: string; size: number}[] = [];
  function validate(path: string) {
    checkPath(path);
    const parts = path.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const leaf = depth === parts.length;
      const prefix = parts.slice(0, depth).join('/');
      const canonical = prefix.normalize('NFC').toLowerCase();
      const expected = (leaf ? 'file:' : 'dir:') + prefix;
      if (logical.has(canonical) && (leaf || logical.get(canonical) !== expected)) {
        throw new SkillImportError('Há caminhos sobrepostos na distribuição.');
      }
      logical.set(canonical, expected);
    }
  }
  const paths = [...files.keys()].sort();
  for (const path of paths) {
    const file = files.get(path)!;
    manifest.push({ path, sha256: fileSha256(file), size: fileSize(file) });
  }
  // Keep the baseline ZIP collation, including the generated manifest, regardless of the host locale.
  const order = new Intl.Collator('en-US');
  const entries: [string, SourceFile][] = paths.map(path => [path, files.get(path)!]);
  const manifestBytes = Buffer.from(JSON.stringify({ files: manifest, sourcePath }));
  const manifestSha256 = digest(manifestBytes);
  entries.push(['.plugway-manifest.json', { data: manifestBytes, mode: 0o644 }]);
  entries.sort(([a], [b]) => order.compare(a.toLowerCase(), b.toLowerCase()) || (a < b ? -1 : a > b ? 1 : 0));
  for (const [path] of entries) validate(path);

  await mkdir(directory, { recursive: true });
  const tmpZip = join(directory, '.bundle-' + randomUUID() + '.tmp');
  const tmpDeflate = join(directory, '.deflate-' + randomUUID() + '.tmp');
  const out = await open(tmpZip, 'w', 0o600);
  const zipHash = createHash('sha256');
  let offset = 0;
  let renamed = false;

  async function emit(buf: Buffer) {
    if (!buf.length) return;
    zipHash.update(buf);
    await writeAll(out, buf);
    offset += buf.length;
    if (offset > 0xffffffff) throw new SkillImportError('Distribuição compactada excede o limite do formato ZIP.');
  }

  async function emitFile(filePath: string) {
    for await (const chunk of createReadStream(filePath, { highWaterMark: 64 * 1024 })) {
      await emit(chunk as Buffer);
    }
  }

  try {
    const records: CentralRecord[] = [];
    for (const [path, file] of entries) {
      const nameBytes = Buffer.from(path, 'utf8');
      const uncompressedSize = fileSize(file);
      const perm = (file.mode & 0o111) ? 0o755 : 0o644;
      const externalAttr = (((0o100000 | perm) << 16) >>> 0);
      const localOffset = offset;
      const skipDeflate = uncompressedSize === 0 || INCOMPRESSIBLE_EXT.test(path);

      let method = 0;
      let crc = 0;
      let compressedSize = uncompressedSize;
      let payloadBuffer: Buffer | undefined;
      let payloadPath: string | undefined;
      let cleanupDeflate = false;

      if (file.data) {
        crc = uncompressedSize ? (crc32(file.data) >>> 0) : 0;
        if (!skipDeflate) {
          const deflated = await deflateRawAsync(file.data);
          if (deflated.length < uncompressedSize) {
            method = 8;
            compressedSize = deflated.length;
            payloadBuffer = deflated;
          } else {
            payloadBuffer = file.data;
          }
        } else {
          payloadBuffer = file.data;
        }
      } else if (skipDeflate) {
        crc = uncompressedSize ? await streamFileCrc32(file.filePath) : 0;
        payloadPath = file.filePath;
      } else if (uncompressedSize <= DEFLATE_MEM_THRESHOLD) {
        const raw = await readFile(file.filePath);
        crc = crc32(raw) >>> 0;
        const deflated = await deflateRawAsync(raw);
        if (deflated.length < uncompressedSize) {
          method = 8;
          compressedSize = deflated.length;
          payloadBuffer = deflated;
        } else {
          payloadBuffer = raw;
        }
      } else {
        cleanupDeflate = true;
        const result = await deflateFileToTemp(file.filePath, tmpDeflate);
        crc = result.crc;
        if (result.compressedSize < uncompressedSize) {
          method = 8;
          compressedSize = result.compressedSize;
          payloadPath = tmpDeflate;
        } else {
          payloadPath = file.filePath;
        }
      }

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 4);
      localHeader.writeUInt16LE(ZIP_UTF8_FLAG, 6);
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(DOS_TIME_2000_01_01, 10);
      localHeader.writeUInt16LE(DOS_DATE_2000_01_01, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(compressedSize, 18);
      localHeader.writeUInt32LE(uncompressedSize, 22);
      localHeader.writeUInt16LE(nameBytes.length, 26);
      localHeader.writeUInt16LE(0, 28);

      await emit(localHeader);
      await emit(nameBytes);
      if (payloadBuffer) await emit(payloadBuffer);
      else if (payloadPath && compressedSize > 0) await emitFile(payloadPath);
      if (cleanupDeflate) await rm(tmpDeflate, { force: true });

      records.push({ nameBytes, method, crc, compressedSize, uncompressedSize, externalAttr, localOffset });
    }

    const cdOffset = offset;
    for (const rec of records) {
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(ZIP_VERSION_MADE_UNIX, 4);
      central.writeUInt16LE(ZIP_VERSION_NEEDED, 6);
      central.writeUInt16LE(ZIP_UTF8_FLAG, 8);
      central.writeUInt16LE(rec.method, 10);
      central.writeUInt16LE(DOS_TIME_2000_01_01, 12);
      central.writeUInt16LE(DOS_DATE_2000_01_01, 14);
      central.writeUInt32LE(rec.crc, 16);
      central.writeUInt32LE(rec.compressedSize, 20);
      central.writeUInt32LE(rec.uncompressedSize, 24);
      central.writeUInt16LE(rec.nameBytes.length, 28);
      central.writeUInt16LE(0, 30);
      central.writeUInt16LE(0, 32);
      central.writeUInt16LE(0, 34);
      central.writeUInt16LE(0, 36);
      central.writeUInt32LE(rec.externalAttr, 38);
      central.writeUInt32LE(rec.localOffset, 42);
      await emit(central);
      await emit(rec.nameBytes);
    }
    const cdSize = offset - cdOffset;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(records.length, 8);
    eocd.writeUInt16LE(records.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    eocd.writeUInt16LE(0, 20);
    await emit(eocd);

    await out.close();
    const sha256 = zipHash.digest('hex');
    const filename = sha256 + '.zip';
    await rename(tmpZip, join(directory, filename));
    renamed = true;
    return { filename, sha256, size: offset, manifestSha256 };
  } finally {
    await out.close().catch(() => {});
    await rm(tmpDeflate, { force: true }).catch(() => {});
    if (!renamed) await rm(tmpZip, { force: true }).catch(() => {});
  }
}
