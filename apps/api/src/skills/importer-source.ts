import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { pinnedHttpRequest } from '@plugway/core/dist/pinned-http';
import { SkillImportError } from './importer-archive';

const selector = '(?:latest|[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z.-]+)?)';
const repo = '([A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]+)';
const repoURL = new RegExp('^https://github\\.com/' + repo + '/?$','i');
// Pasta de um repositório grande: https://github.com/dono/repo/tree/<ref>/<pasta> (ref sem barra).
const treeURL = new RegExp('^https://github\\.com/' + repo + '/tree/([A-Za-z0-9._-]{1,100})/([A-Za-z0-9._ /-]{1,300}?)/?$','i');
const wrapper = new RegExp('^npx skills(?:@(' + selector + '))? add (?:https://github\\.com/)?' + repo + '(?: -a (?:codex|claude-code))?$');
const gsd = new RegExp('^npx @opengsd/gsd-core(?:@(' + selector + '))?$');
const impeccable = new RegExp('^npx impeccable(?:@(' + selector + '))? install$');
export type SkillSource = {repo: string; npmVersion?: string; installer?: string; ref?: string; path?: string};

/** Identidade do pacote: o repositório, ou o repositório + pasta quando a importação é parcial. */
export const sourceKeyOf = (s: SkillSource, plugin = false) => (plugin ? 'plugin:' : '') + 'github:' + s.repo + (s.path ? '#' + s.path : '');

export function parseSource(source: string, plugin = false): SkillSource {
  const input = source.trim();
  const tree = treeURL.exec(input);
  if (tree) {
    const value = tree[1].toLowerCase().replace(/\.git$/, '');
    const path = tree[3];
    const parts = path.split('/');
    if (value.split('/').every(s => s && s !== '.' && s !== '..') && parts.every(s => s.trim() && s !== '.' && s !== '..')) {
      return { repo: value, ref: tree[2], path };
    }
  }
  const git = repoURL.exec(input), skills = plugin ? null : wrapper.exec(input);
  if (git || skills) {
    const value = (git?.[1] ?? skills![2]).toLowerCase().replace(/\.git$/, '');
    if (value.split('/').every(s => s && s !== '.' && s !== '..')) return { repo: value, ...(skills && {installer: skills[1] ?? 'latest'}) };
  }
  if (plugin) throw new SkillImportError('Informe a URL pública de um repositório ou de uma pasta de plugin no GitHub.');
  const g = gsd.exec(input), i = impeccable.exec(input);
  if (g) return { repo: 'open-gsd/gsd-core', npmVersion: g[1] ?? 'latest' };
  if (i) return { repo: 'pbakaus/impeccable', npmVersion: i[1] ?? 'latest' };
  throw new SkillImportError('Use uma URL de repositório público GitHub (ou de uma pasta dele: https://github.com/dono/repo/tree/main/pasta), npx skills add, npx @opengsd/gsd-core ou npx impeccable install. A versão pode ser explícita.');
}

const hosts = new Set(['registry.npmjs.org', 'api.github.com', 'codeload.github.com', 'raw.githubusercontent.com', 'nodejs.org']);
export async function fetchStream(raw: string, limit: number, deadline: AbortSignal, timeoutMs?: number): Promise<Readable> {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.has(url.hostname)) {
    throw new SkillImportError('Destino de distribuição não permitido.');
  }
  const signal = timeoutMs ? AbortSignal.any([deadline, AbortSignal.timeout(timeoutMs)]) : deadline;
  try {
    const response = await pinnedHttpRequest(url, { method: 'GET', sensitive: false, signal, headers: { 'user-agent': 'Plugway-skill-import', 'accept-encoding': 'identity' } });
    const max = limit * 1024 * 1024;
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) {
      await response.body?.cancel();
      throw new SkillImportError('A origem pública recusou o download ou excedeu o limite de tamanho (' + response.status + ').');
    }
    const source = Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
    let size = 0;
    const bounded = new Transform({
      transform(chunk, _encoding, cb) {
        size += chunk.length;
        if (size > max) {
          source.destroy();
          cb(new SkillImportError('Download excede o limite de tamanho.'));
          return;
        }
        cb(null, chunk);
      },
    });
    source.on('error', err => {
      bounded.destroy(err instanceof SkillImportError ? err : new SkillImportError('Não foi possível obter a distribuição da origem pública.'));
    });
    bounded.on('close', () => {
      if (!source.destroyed) source.destroy();
    });
    source.pipe(bounded);
    return bounded;
  } catch (e) {
    if (e instanceof SkillImportError) throw e;
    throw new SkillImportError('Não foi possível obter a distribuição da origem pública.');
  }
}

export async function fetchBytes(raw: string, limit: number, deadline: AbortSignal) {
  const stream = await fetchStream(raw, limit, deadline, 120000);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      chunks.push(buf);
    }
    return Buffer.concat(chunks, size);
  } catch (e) {
    if (e instanceof SkillImportError) throw e;
    throw new SkillImportError('Não foi possível obter a distribuição da origem pública.');
  }
}

async function metadata(url: string, deadline: AbortSignal) {
  const bytes = await fetchBytes(url, 2, deadline);
  try { return JSON.parse(bytes.toString()); }
  catch { throw new SkillImportError('Metadados inválidos na origem pública.'); }
}

export async function githubRevision(repo: string, ref: string, deadline: AbortSignal): Promise<string> {
  const commit = await metadata('https://api.github.com/repos/' + repo + '/commits/' + encodeURIComponent(ref), deadline);
  if (!/^[0-9a-f]{40}$/.test(commit.sha)) throw new SkillImportError('Revisão GitHub inválida.');
  return commit.sha;
}

export async function npmPackage(name: string, version: string, deadline: AbortSignal) {
  const item = await metadata('https://registry.npmjs.org/' + encodeURIComponent(name) + '/' + encodeURIComponent(version), deadline);
  if (item.name !== name || !new RegExp('^' + selector + '$').test(item.version) || item.version === 'latest' ||
      (version !== 'latest' && item.version !== version) || !/^sha512-[\w+/]+=*$/.test(item.dist?.integrity) ||
      !String(item.dist.tarball).startsWith('https://registry.npmjs.org/')) throw new SkillImportError('Distribuição npm inválida.');
  return item as {version:string; gitHead?:string; dist:{tarball:string;integrity:string}; optionalDependencies?:Record<string,string>};
}

export async function npmBytes(item: Awaited<ReturnType<typeof npmPackage>>, deadline: AbortSignal) {
  const data = await fetchBytes(item.dist.tarball, 100, deadline);
  if ('sha512-' + createHash('sha512').update(data).digest('base64') !== item.dist.integrity) throw new SkillImportError('Falha na integridade npm.');
  return data;
}
