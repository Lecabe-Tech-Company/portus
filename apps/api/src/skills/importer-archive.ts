import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import AdmZip from 'adm-zip';
import { extract } from 'tar-stream';

export class SkillImportError extends Error {}
export interface SourceFile { data: Buffer; mode: number }
export type Files = Map<string, SourceFile>;
const MiB = 1024 * 1024;
export const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

// Archives are also extracted on Windows, where alternate streams, reserved names and case aliases are special.
export function checkPath(path: string) {
  if (!path || path.length > 650 || path.split('/').some(s => !s || s.length > 255 || s === '.' || s === '..' ||
    /[<>:"\\|?*\x00-\x1f\x7f]|[. ]$/.test(s) || /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(s))) {
    throw new SkillImportError('A distribuição contém um caminho de arquivo inválido.');
  }
}

/** Retain regular files only, strip the single outer directory used by npm/GitHub. Never extract to disk. */
export async function readTar(bytes: Buffer, select: (p: string) => boolean = () => true): Promise<Files> {
  const result: Files = new Map();
  const tar = extract();
  let total = 0, entries = 0;
  let wrapper: string | undefined;
  const budget = new Transform({ transform(chunk, _encoding, cb) {
    total += chunk.length;
    cb(total > 200 * MiB ? new SkillImportError('Distribuição descompactada excede 200 MiB.') : null, chunk);
  } });
  const stream = pipeline(Readable.from([bytes]), createGunzip(), budget, tar);
  // Observe errors immediately if the reader below is waiting on an entry.
  void stream.catch(() => {});
  try {
    for await (const entry of tar) {
      const { name, size = 0, type, mode = 0o644 } = entry.header;
      if (++entries > 25000 || size > 128 * MiB || !/^[^/\\]+(?:\/|$)/.test(name)) throw new SkillImportError('Arquivo de distribuição fora dos limites.');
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
      const chunks: Buffer[] = [];
      for await (const chunk of entry) if (keep) {
        if (!Buffer.isBuffer(chunk)) throw new SkillImportError('Bloco de distribuição inválido.');
        chunks.push(chunk);
      }
      if (keep) result.set(path, { data: Buffer.concat(chunks), mode });
    }
    await stream;
    if (!wrapper) throw new SkillImportError('Tarball sem pasta raiz.');
  } catch (error) {
    tar.destroy();
    if (error instanceof SkillImportError) throw error;
    throw new SkillImportError('Tarball inválido ou incompleto.');
  }
  return result;
}

export async function saveBundle(files: Files, directory: string, sourcePath?: string) {
  let totalBytes = 0, empty = 0;
  for (const f of files.values()) {
    totalBytes += f.data.length;
    if (!f.data.length) empty++;
  }
  // adm-zip handles empty entries synchronously in the otherwise asynchronous deflate loop.
  if (files.size > 8000 || empty > 256 || totalBytes > 200 * MiB) throw new SkillImportError('Distribuição excede o limite de arquivos ou bytes.');
  const zip = new AdmZip(undefined, { noSort: true });
  const logical = new Map<string, string>();
  const manifest: {path: string; sha256: string; size: number}[] = [];
  function add(path: string, file: SourceFile) {
    checkPath(path);
    const parts = path.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const leaf = depth === parts.length;
      const prefix = parts.slice(0, depth).join('/');
      const canonical = prefix.normalize('NFC').toLowerCase();
      const expected = (leaf ? 'file:' : 'dir:') + prefix;
      if (logical.has(canonical) && (leaf || logical.get(canonical) !== expected)) throw new SkillImportError('Há caminhos sobrepostos na distribuição.');
      logical.set(canonical, expected);
    }
    const entry = zip.addFile(path, file.data, '', (file.mode & 0o111) ? 0o755 : 0o644);
    entry.header.made = 0x0314; // ZIP 2.0 with Unix mode bits, also when the importer runs on Windows.
    entry.header.time = new Date(2000, 0, 1);
  }
  const paths = [...files.keys()].sort();
  for (const path of paths) {
    const file = files.get(path)!;
    manifest.push({ path, sha256: digest(file.data), size: file.data.length });
  }
  // Keep the baseline ZIP collation, including the generated manifest, regardless of the host locale.
  const order = new Intl.Collator('en-US');
  const entries: [string, SourceFile][] = paths.map(path => [path, files.get(path)!]);
  entries.push(['.plugway-manifest.json', {data: Buffer.from(JSON.stringify({ files: manifest, sourcePath })), mode: 0o644}]);
  entries.sort(([a],[b]) => order.compare(a.toLowerCase(), b.toLowerCase()) || (a < b ? -1 : a > b ? 1 : 0));
  for (const [path, file] of entries) add(path,file);
  const content = await zip.toBufferPromise();
  const sha256 = digest(content);
  const filename = sha256 + '.zip';
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, filename), content);
  return { filename, sha256, size: content.length };
}
