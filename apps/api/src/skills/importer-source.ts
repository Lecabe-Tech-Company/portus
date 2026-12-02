import { createHash } from 'node:crypto';
import { pinnedHttpRequest } from '@plugway/core/dist/pinned-http';
import { SkillImportError } from './importer-archive';

const selector = '(?:latest|[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z.-]+)?)';
const repo = '([A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]+)';
const repoURL = new RegExp('^https://github\\.com/' + repo + '/?$','i');
const wrapper = new RegExp('^npx skills(?:@(' + selector + '))? add (?:https://github\\.com/)?' + repo + '(?: -a (?:codex|claude-code))?$');
const gsd = new RegExp('^npx @opengsd/gsd-core(?:@(' + selector + '))?$');
const impeccable = new RegExp('^npx impeccable(?:@(' + selector + '))? install$');
export function parseSource(source: string): {repo: string; npmVersion?: string; installer?: string} {
  const input = source.trim();
  const git = repoURL.exec(input), skills = wrapper.exec(input);
  if (git || skills) {
    const value = (git?.[1] ?? skills![2]).toLowerCase().replace(/\.git$/, '');
    if (value.split('/').every(s => s && s !== '.' && s !== '..')) return { repo: value, ...(skills && {installer: skills[1] ?? 'latest'}) };
  }
  const g = gsd.exec(input), i = impeccable.exec(input);
  if (g) return { repo: 'open-gsd/gsd-core', npmVersion: g[1] ?? 'latest' };
  if (i) return { repo: 'pbakaus/impeccable', npmVersion: i[1] ?? 'latest' };
  throw new SkillImportError('Use uma URL de repositório público GitHub, npx skills add, npx @opengsd/gsd-core ou npx impeccable install. A versão pode ser explícita.');
}

const hosts = new Set(['registry.npmjs.org', 'api.github.com', 'codeload.github.com', 'raw.githubusercontent.com', 'nodejs.org']);
export async function fetchBytes(raw: string, limit: number, deadline: AbortSignal) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.has(url.hostname)) {
    throw new SkillImportError('Destino de distribuição não permitido.');
  }
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(120000)]);
  try {
    const response = await pinnedHttpRequest(url, { method: 'GET', sensitive: false, signal, headers: { 'user-agent': 'Plugway-skill-import', 'accept-encoding': 'identity' } });
    const max = limit * 1024 * 1024;
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) {
      await response.body?.cancel();
      throw new SkillImportError('A origem pública recusou o download ou excedeu o limite de tamanho (' + response.status + ').');
    }
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new SkillImportError('Download excede o limite de tamanho.'); }
      chunks.push(Buffer.from(value));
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
