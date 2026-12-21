import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { parse } from 'yaml';
import type { PluginTarget, SkillArtifact, SkillEntry } from '@plugway/core';
import {
  checkPath, digest, fileSize, MAX_BUNDLE_BYTES, MAX_REPO_DOWNLOAD_MIB, readSourceFile, readTar, saveBundle,
  SkillImportError, type Files, type SourceFile,
} from './importer-archive';
import { fetchBytes, fetchStream, githubRevision, npmBytes, npmPackage, parseSource, sourceKeyOf } from './importer-source';
export { SkillImportError };

export interface ImportedSkillPackage {
  name: string;
  sourceKey: string;
  revision: string;
  provenance: Record<string,string>;
  skills: SkillEntry[];
  artifacts: SkillArtifact[];
}
export interface PreviousSkill {
  key: string;
  sourcePath: string | null;
  commit: string | null;
}

const file = (data: Buffer | string): SourceFile => ({ data: Buffer.isBuffer(data) ? data : Buffer.from(data), mode: 0o644 });
const baseNode = 'https://nodejs.org/dist/v24.23.0';
const nodeSha = '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25';
function required(files: Files, path: string) {
  const value = files.get(path);
  if (!value) throw new SkillImportError('O pacote não contém o arquivo esperado: ' + path);
  return value;
}

function folder(files: Files, prefix: string) {
  const scoped: Files = new Map();
  for (const [path, f] of files) if (path.startsWith(prefix)) scoped.set(path.slice(prefix.length), f);
  return scoped;
}

async function skill(files: Files): Promise<SkillEntry> {
  const sourceFile = required(files, 'SKILL.md');
  if (fileSize(sourceFile) > 160 * 1024) throw new SkillImportError('SKILL.md excede 160 KiB.');
  const source = await readSourceFile(sourceFile);
  const match = /^\uFEFF?---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/.exec(source.toString());
  if (!match) throw new SkillImportError('SKILL.md não contém frontmatter válido.');
  let info;
  try { info = parse(match[1], {maxAliasCount: 0}); }
  catch { throw new SkillImportError('Frontmatter inválido em SKILL.md.'); }
  if (typeof info?.name !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,119}$/.test(info.name) ||
      typeof info.description !== 'string' || !info.description.trim() || info.description.length > 4000) {
    throw new SkillImportError('Nome ou descrição da skill inválido.');
  }
  const references: Record<string,string> = Object.create(null);
  let referenceBytes = 0;
  for (const [path, f] of files) {
    const size = fileSize(f);
    if (path === 'SKILL.md' || !/\.(?:md|txt)$/i.test(path) || size > 128 * 1024) continue;
    referenceBytes += size;
    if (referenceBytes > 4 * 1024 * 1024) throw new SkillImportError('Referências de texto excedem 4 MiB por skill.');
    references[path] = (await readSourceFile(f)).toString();
  }
  const body = match[2].trim();
  const dependency = /^Call the Skill tool with "([a-z0-9-]+)"\.?$/.exec(body);
  return { name: info.name, key: info.name, description: info.description.trim(), body, references,
    explicitOnly: info['disable-model-invocation'] === true, dependencies: dependency ? [dependency[1]] : [] };
}

const sameLicense = /^(LICENSE|LICENCE|NOTICE)(\.(md|txt))?$/i;
function withLicense(scoped: Files, all: Files) {
  for (const [name, value] of all) if (sameLicense.test(name) && !scoped.has(name)) scoped.set(name, value);
  return scoped;
}

async function skillsArchive(files: Files, directory: string, deadline: AbortSignal, previousSkills: PreviousSkill[], commit: string) {
  const manifest = files.get('.claude-plugin/plugin.json');
  let declared: string[] | undefined;
  if (manifest) {
    if (fileSize(manifest) > 1024 * 1024) throw new SkillImportError('Manifesto do plugin excede 1 MiB.');
    try {
      const value: unknown = JSON.parse((await readSourceFile(manifest)).toString()).skills;
      if (value !== undefined) {
        const paths = typeof value === 'string' ? [value] : value;
        if (!Array.isArray(paths) || paths.length > 1024) throw new Error();
        declared = paths.map(p => {
          if (p === '.' || p === './') return '';
          if (typeof p !== 'string') throw new Error();
          const path = p.replace(/^\.\//,'').replace(/\/$/,'');
          checkPath(path);
          return posix.basename(path) === 'SKILL.md' ? path : path + '/';
        });
      }
    } catch { throw new SkillImportError('Manifesto do plugin inválido.'); }
  }
  const allRoots = new Set([...files.keys()].filter(p => posix.basename(p) === 'SKILL.md').map(p => p.slice(0, -8)));
  let roots = [...allRoots].filter(root => !declared || declared.some(path =>
    path.endsWith('SKILL.md') ? root + 'SKILL.md' === path : root.startsWith(path)));
  // Manifesto apontando para caminhos sem skill (ex.: "./skills" inexistente): usa todos os SKILL.md do repositório.
  if (!roots.length) roots = [...allRoots];
  if (!roots.length) throw new SkillImportError('Nenhuma skill encontrada: o repositório (ou a pasta) precisa ter ao menos um arquivo SKILL.md.');
  if (roots.length > 256) {
    throw new SkillImportError(`O repositório tem ${roots.length} skills e o limite por importação é 256. Importe uma pasta por vez, ex.: https://github.com/dono/repo/tree/main/<pasta>.`);
  }
  const folders = new Map(roots.map(root => [root, new Map<string, SourceFile>()]));
  const licenses: Files = new Map();
  for (const [path, f] of files) {
    if (sameLicense.test(path)) licenses.set(path,f);
    // Bind to the nearest skill root, including unpublished roots that must stay private.
    let parent = path.lastIndexOf('/');
    while (parent >= 0 && !allRoots.has(path.slice(0,parent + 1))) {
      parent = parent === 0 ? -1 : path.lastIndexOf('/',parent - 1);
    }
    folders.get(path.slice(0,parent + 1))?.set(path.slice(parent + 1),f);
  }
  const candidates: { scoped: Files; entry: SkillEntry & { sourcePath: string } }[] = [];
  for (const [root, scoped] of folders) {
    candidates.push({ scoped, entry: { ...(await skill(scoped)), sourcePath: root + 'SKILL.md' } });
  }
  const names = new Map<string, typeof candidates>();
  for (const candidate of candidates) {
    const name = candidate.entry.name;
    if (!names.has(name)) names.set(name,[]);
    names.get(name)!.push(candidate);
  }
  // A previous grant for a bare name must not switch to whichever homonym happens to survive.
  const qualified = new Set<string>();
  const bare = new Map<string, PreviousSkill[]>();
  for (const previous of previousSkills) {
    const at = previous.key.indexOf('@');
    if (at >= 0) qualified.add(previous.key.slice(0, at));
    else {
      if (!bare.has(previous.key)) bare.set(previous.key, []);
      bare.get(previous.key)!.push(previous);
    }
  }
  for (const [name, group] of names) {
    const history = bare.get(name) ?? [];
    const knownPaths = history.flatMap(s => s.sourcePath ? [s.sourcePath] : []);
    // Legacy metadata had no path. The same immutable commit can establish it on reimport.
    const unverifiable = history.length > 0 && !knownPaths.length && !history.some(s => s.commit === commit);
    if (group.length > 1 || unverifiable || knownPaths.some(p => p !== group[0].entry.sourcePath)) qualified.add(name);
    if (qualified.has(name)) {
      for (const { entry } of group) entry.key = name + '@' + digest(Buffer.from(entry.sourcePath));
    }
  }
  const artifacts: SkillArtifact[] = [];
  const fingerprint: string[] = [];
  let catalogBytes = 0, bundleBytes = 0;
  for (const { scoped, entry } of candidates) {
    if (deadline.aborted) throw new SkillImportError('Importação excedeu 15 minutos.');
    entry.dependencies = entry.dependencies.map(name => {
      const targets = names.get(name) ?? [];
      if (targets.length === 1) return targets[0].entry.key;
      const collection = posix.dirname(posix.dirname(entry.sourcePath));
      const siblings = targets.filter(t => posix.dirname(posix.dirname(t.entry.sourcePath)) === collection);
      // A bare dependency is intentionally unresolvable at publication when several paths match.
      return siblings.length === 1 ? siblings[0].entry.key : name;
    });
    catalogBytes += Buffer.byteLength(JSON.stringify(entry));
    if (catalogBytes > 8 * 1024 * 1024) throw new SkillImportError('Catálogo de instruções e referências excede 8 MiB.');
    withLicense(scoped,licenses);
    for (const f of scoped.values()) bundleBytes += fileSize(f);
    if (bundleBytes > MAX_BUNDLE_BYTES) throw new SkillImportError('Conjunto de distribuições excede 1,5 GiB.');
    const artifact = await saveBundle(scoped, directory, qualified.has(entry.name) ? entry.sourcePath : undefined);
    fingerprint.push(JSON.stringify([entry.key, entry.sourcePath, [...entry.dependencies].sort(), artifact.sha256]));
    artifacts.push({ ...artifact, skillKeys: [entry.key], client: 'any', platform: 'any', requiresInstaller: false,
      instructions: 'Use a pasta extraída como diretório base da skill. Leia SKILL.md e as referências relativas a partir dessa pasta.' });
  }
  return { skills: candidates.map(c => c.entry), artifacts, fingerprint: digest(Buffer.from(fingerprint.sort().join('\n'))) };
}

const getRepo = async (repo: string, sha: string, deadline: AbortSignal, select?: (p: string) => boolean, stageDir?: string) =>
  readTar(await fetchStream('https://codeload.github.com/' + repo + '/tar.gz/' + sha, MAX_REPO_DOWNLOAD_MIB, deadline), select, stageDir);

const pluginManifests = [
  { client: 'codex', manifestPath: '.codex-plugin/plugin.json' },
  { client: 'claude-code', manifestPath: '.claude-plugin/plugin.json' },
] as const;

async function pluginsArchive(files: Files, path: string | undefined, directory: string, deadline: AbortSignal) {
  const prefix = path ? path + '/' : '';
  const roots = new Set<string>();
  for (const name of files.keys()) {
    if (!name.startsWith(prefix)) continue;
    for (const { manifestPath } of pluginManifests) {
      if (name === manifestPath || name.endsWith('/' + manifestPath)) roots.add(name.slice(0, -manifestPath.length));
    }
  }
  if (roots.has(prefix)) {
    roots.clear();
    roots.add(prefix);
  }
  if (!roots.size) throw new SkillImportError('Nenhum manifesto .codex-plugin/plugin.json ou .claude-plugin/plugin.json encontrado.');
  if (roots.size > 256) throw new SkillImportError('A origem tem mais de 256 plugins. Importe uma pasta por vez.');
  const bundles = new Map([...roots].sort().map(root => [root, new Map<string, SourceFile>()]));
  const licenses: Files = new Map();
  for (const [name, value] of files) {
    if (sameLicense.test(name)) licenses.set(name, value);
    let parent = name.lastIndexOf('/');
    while (parent >= 0 && !bundles.has(name.slice(0, parent + 1))) parent = parent ? name.lastIndexOf('/', parent - 1) : -1;
    bundles.get(name.slice(0, parent + 1))?.set(name.slice(parent + 1), value);
  }
  const skills: SkillEntry[] = [];
  const artifacts: SkillArtifact[] = [];
  let total = 0;
  for (const [root, bundle] of bundles) {
    if (deadline.aborted) throw new SkillImportError('Importação excedeu 15 minutos.');
    const plugin: PluginTarget[] = [];
    const descriptions: string[] = [];
    for (const manifest of pluginManifests) {
      const source = bundle.get(manifest.manifestPath);
      if (!source) continue;
      const location = root + manifest.manifestPath;
      if (fileSize(source) > 1024 * 1024) throw new SkillImportError('Manifesto de plugin excede 1 MiB: ' + location);
      let data;
      try { data = JSON.parse((await readSourceFile(source)).toString('utf8').replace(/^\uFEFF/, '')); }
      catch { throw new SkillImportError('JSON de plugin inválido: ' + location); }
      if (typeof data?.name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(data.name)) {
        throw new SkillImportError('Nome de plugin inválido: ' + location);
      }
      plugin.push({ ...manifest, name: data.name });
      if (typeof data.description === 'string' && data.description.trim()) descriptions.push(data.description.trim().slice(0, 4000));
    }
    const primary = plugin[0];
    const aliases = [...new Set(plugin.map(target => target.name))];
    const key = 'plugin@' + digest(Buffer.from(JSON.stringify([root, [...aliases].sort()])));
    skills.push({ key, name: primary.name, description: descriptions[0] ?? 'Plugin para ' + plugin.map(p => p.client).join(' e '),
      sourcePath: root + primary.manifestPath, aliases, body: 'Use import_plugin para importar esta distribuição no cliente.',
      references: {}, dependencies: [], explicitOnly: true, plugin });
    withLicense(bundle, licenses);
    for (const member of bundle.values()) total += fileSize(member);
    if (total > MAX_BUNDLE_BYTES) throw new SkillImportError('Conjunto de plugins excede 1,5 GiB.');
    const artifact = await saveBundle(bundle, directory, root + primary.manifestPath);
    artifacts.push({ ...artifact, skillKeys: [key], client: plugin.length === 1 ? primary.client : 'any', platform: 'any',
      requiresInstaller: true, instructions: 'Importe a pasta extraída como plugin nativo pelo MCP com import_plugin.' });
  }
  const fingerprint = digest(Buffer.from(JSON.stringify(artifacts.map(({ skillKeys, sha256 }) => [skillKeys, sha256]))));
  return { skills, artifacts, fingerprint };
}

// Stage the official installer in a separate work directory: it writes client config and a per-user defaults file.
const prepareGsd = `const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const client = process.argv[2];
if (!['codex','claude-code'].includes(client)) throw new Error('Use codex ou claude-code.');
let base = process.cwd();
for (const part of ['.plugway','generated']) {
  base = path.join(base,part);
  try { fs.mkdirSync(base); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const stat = fs.lstatSync(base);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Diretório local inseguro para o runtime GSD.');
}
const stage = fs.mkdtempSync(path.join(base,'gsd-'));
const home = path.join(stage,'home');
fs.mkdirSync(home);
const env = { ...process.env, USERPROFILE: home, HOME: home, GSD_HOME: home, CODEX_HOME: path.join(home,'.codex'),
  CLAUDE_CONFIG_DIR: path.join(home,'.claude'), APPDATA: path.join(home,'AppData','Roaming'),
  LOCALAPPDATA: path.join(home,'AppData','Local'), GIT_CONFIG_GLOBAL: path.join(home,'.gitconfig'), CI:'1',
  npm_config_offline:'true', PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH };
const flag = client === 'codex' ? '--codex' : '--claude';
const child = spawnSync(process.execPath, [path.join(__dirname,'package','bin','install.js'),flag,'--local','--no-legacy-cleanup'],
  {env, cwd:stage, stdio:['ignore','inherit','inherit']});
if (child.error) throw child.error;
if (child.status !== 0) process.exit(child.status || 1);
console.log('GSD runtime:',path.join(stage,client==='codex'?'.codex':'.claude'));
`;

async function gsdPackage(version: string, directory: string, deadline: AbortSignal) {
  const pkg = await npmPackage('@opengsd/gsd-core', version, deadline);
  const all = await readTar(await npmBytes(pkg, deadline));
  required(all, 'bin/install.js');
  const entrypoints = [...all.keys()].filter(p => /^skills\/[^/]+\/SKILL\.md$/.test(p));
  if (entrypoints.length > 256) throw new SkillImportError('Distribuição GSD excede 256 skills.');
  const skills = await Promise.all(entrypoints.map(p => skill(folder(all, p.slice(0, -8)))));
  if (!skills.some(s => s.key === 'gsd-new-project') || new Set(skills.map(s=>s.key)).size !== skills.length || Buffer.byteLength(JSON.stringify(skills)) > 8 * 1024 * 1024) {
    throw new SkillImportError('Formato GSD sem catálogo de skills compatível.');
  }
  const binary = await fetchBytes(baseNode + '/win-x64/node.exe', 125, deadline);
  if (digest(binary) !== nodeSha) throw new SkillImportError('Hash inesperado do Node portátil.');
  const contents: Files = new Map();
  for (const [key,v] of all) contents.set('package/' + key, v);
  contents.set('runtime/node.exe',file(binary));
  contents.set('runtime/LICENSE',file(await fetchBytes('https://raw.githubusercontent.com/nodejs/node/v24.23.0/LICENSE', 2, deadline)));
  contents.set('prepare-gsd.cjs',file(prepareGsd));
  const artifact = await saveBundle(contents, directory);
  const instructions = 'Na raiz do projeto, com $bundle apontando para a extração, execute & "$bundle/runtime/node.exe" "$bundle/prepare-gsd.cjs" codex (no Claude Code, use claude-code como último argumento). No diretório GSD runtime impresso, leia skills/<nome>/SKILL.md para Codex ou commands/<nome>.md para Claude Code. Use o workspace real como diretório de trabalho e o node.exe distribuído para executar gsd-core/bin/gsd-tools.cjs nesse runtime. Mantenha os planos fora de .plugway. Hooks e subagentes nativos têm compatibilidade separada.';
  return { name:'GSD Core', revision: pkg.version + '-' + artifact.sha256.slice(0,16), provenance: {
    npm:'@opengsd/gsd-core@' + pkg.version, integrity:pkg.dist.integrity, node:'v24.23.0', ...(pkg.gitHead && {commit:pkg.gitHead}) },
    skills, artifacts:[{...artifact, client:'any', platform:'win32-x64', skillKeys:skills.map(s=>s.key), instructions, requiresInstaller:true}] };
}

async function impeccablePackage(repo: string, version: string, directory: string, deadline: AbortSignal) {
  const npm = await npmPackage('impeccable', version, deadline);
  const engineVersion = npm.optionalDependencies?.['@impeccable/cli-windows-x64'];
  if (!engineVersion || !/^\d+\.\d+\.\d+$/.test(engineVersion)) throw new SkillImportError('A revisão não declara um motor Windows x64 fixo.');
  const sha = await githubRevision(repo, npm.gitHead || 'skill-v' + npm.version, deadline);
  const all = await getRepo(repo, sha, deadline, p => p.startsWith('.agents/skills/impeccable/') || p.startsWith('.claude/skills/impeccable/') || sameLicense.test(p));
  const engine = await npmPackage('@impeccable/cli-windows-x64', engineVersion, deadline);
  const exe = required(await readTar(await npmBytes(engine, deadline)), 'bin/impeccable.exe');
  const engineHash = digest(await readSourceFile(exe));
  const artifacts:SkillArtifact[] = [];
  const canonical = await skill(folder(all,'.agents/skills/impeccable/'));
  for (const [client, prefix] of [['codex','.agents'],['claude-code','.claude']] as const) {
    const files = withLicense(folder(all, prefix + '/skills/impeccable/'), all);
    const expected = (await readSourceFile(required(files,'scripts/engine-checksums.txt'))).toString().split(/\r?\n/).some(line => {
      const [v,name,hash] = line.trim().split(/\s+/);
      return v === engineVersion && name === 'impeccable-windows-x64.exe' && hash === engineHash;
    });
    if (!expected || (await readSourceFile(required(files,'scripts/VERSION'))).toString().trim() !== engineVersion) throw new SkillImportError('Hash ou versão do motor incompatível com a skill.');
    files.set('scripts/bin/windows-x64/impeccable.exe',exe);
    const artifact = await saveBundle(files,directory);
    artifacts.push({...artifact, client, platform:'win32-x64', skillKeys:['impeccable'], requiresInstaller:false,
      instructions:'Leia o SKILL.md da variante extraída. Para o detector, rode o binário incluído a partir do workspace: & "$bundle/scripts/bin/windows-x64/impeccable.exe" detect <caminho>. Para os comandos que precisam das referências da skill, use "$bundle/scripts/impeccable.cmd". O hook automático é uma capacidade separada.'});
  }
  return {name:'Impeccable', revision:npm.version + '-' + sha, provenance:{npm:'impeccable@'+npm.version, integrity:npm.dist.integrity,
    commit:sha,engine:engineVersion, engineIntegrity:engine.dist.integrity}, skills:[canonical], artifacts};
}

export async function buildSkillImport(source: string, artifactDirectory: string, previousSkills: PreviousSkill[] = [], plugin = false): Promise<ImportedSkillPackage> {
  const input = parseSource(source, plugin);
  const sourceKey = sourceKeyOf(input, plugin);
  const deadline = AbortSignal.timeout(15 * 60 * 1000);
  const installer = input.installer ? await npmPackage('skills',input.installer,deadline) : undefined;
  let pkg: Omit<ImportedSkillPackage,'sourceKey'>;
  if (!plugin && input.repo === 'open-gsd/gsd-core') pkg = await gsdPackage(input.npmVersion ?? 'latest',artifactDirectory,deadline);
  else if (!plugin && input.repo === 'pbakaus/impeccable') pkg = await impeccablePackage(input.repo,input.npmVersion ?? 'latest',artifactDirectory,deadline);
  else {
    await mkdir(artifactDirectory, { recursive: true });
    const rawStage = await mkdtemp(join(artifactDirectory, '.raw-'));
    try {
      const commit = await githubRevision(input.repo,input.ref ?? 'HEAD',deadline);
      // Pasta: só ela e a licença da raiz; o manifesto do plugin vale para o repositório inteiro e fica de fora.
      const files = await getRepo(input.repo,commit,deadline,input.path
        ? p => p.startsWith(input.path + '/') || sameLicense.test(p)
        : !plugin && input.repo === 'mattpocock/skills'
          ? p => p.startsWith('skills/') || sameLicense.test(p) || p === '.claude-plugin/plugin.json'
          : undefined, rawStage);
      const {skills, artifacts, fingerprint} = plugin
        ? await pluginsArchive(files, input.path, artifactDirectory, deadline)
        : await skillsArchive(files,artifactDirectory,deadline,previousSkills,commit);
      const name = plugin && skills.length === 1 ? skills[0].name : input.path ? input.repo + '/' + input.path : input.repo;
      pkg = {name,revision:commit+'-'+fingerprint,
        provenance:{commit,...(input.path && {path:input.path})},skills,artifacts};
    } finally {
      await rm(rawStage, { recursive: true, force: true });
    }
  }
  if (installer) {
    pkg.provenance.installer = 'skills@' + installer.version;
    pkg.revision += '+skills.' + installer.version;
  }
  if (deadline.aborted) throw new SkillImportError('Importação excedeu 15 minutos.');
  return {...pkg,sourceKey};
}
