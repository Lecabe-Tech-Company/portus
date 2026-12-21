const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { gzipSync } = require('node:zlib');
const { buffer } = require('node:stream/consumers');
const { createHash } = require('node:crypto');
const tar = require('tar-stream');
const AdmZip = require('adm-zip');
const http = require('@plugway/core/dist/pinned-http');
const { parseSource } = require('../apps/api/dist/skills/importer-source');
const { readTar, saveBundle, checkPath } = require('../apps/api/dist/skills/importer-archive');
const { buildSkillImport } = require('../apps/api/dist/skills/importer');

async function tgz(entries) {
  const pack = tar.pack();
  const contents = buffer(pack);
  for (const [path, body, extra] of entries) pack.entry({ name: 'repository/' + path, ...extra }, body);
  pack.finalize();
  return gzipSync(await contents);
}

test('inputs are parsed as package selectors and have no execution syntax', () => {
  assert.deepEqual(parseSource('npx skills@1.9.1 add mattpocock/skills -a codex'), {repo:'mattpocock/skills',installer:'1.9.1'});
  assert.equal(parseSource('npx @opengsd/gsd-core@1.24.0').npmVersion,'1.24.0');
  assert.equal(parseSource('npx impeccable@4.13.0 install').repo,'pbakaus/impeccable');
  for (const text of ['npx impeccable install && whoami','npx evil install','https://evil.org/o/r','https://github.com/o/..','https://github.com@evil.org/u/r']) assert.throws(() => parseSource(text));
});

test('rejects unsafe archive members and case-insensitive collisions', async () => {
  for (const p of ['../evil','d/../f','C:/tmp/file','a\\b','dir/NUL.txt','dir/file:stream','/tmp/file']) assert.throws(() => checkPath(p));
  await assert.rejects(readTar(await tgz([['s/link','',{type:'symlink',linkname:'../outside'}]])));
  await assert.rejects(readTar(await tgz([['../f','body']])));
  const file = { data: Buffer.from('x'), mode: 0o644 };
  await assert.rejects(saveBundle(new Map([['a/b',file],['A/c',file]]),tmpdir()), /sobrepostos/);
});

test('requires one enclosing tar directory even for entries outside the selected subtree', async () => {
  const archive = await tgz([['keep/file','ok'],['ignored','outside',{name:'another/ignored'}]]);
  await assert.rejects(readTar(archive,p => p.startsWith('keep/')),/pasta raiz/);
  await assert.rejects(readTar(await tgz([['bad','data',{name:'top-level-file'}]])),/pasta raiz/);
  await assert.rejects(readTar(await tgz([['bad','data',{name:'../inside'}]])),/inválido/);
});

test('Unicode ZIP paths produce identical bytes with different default collation and insertion order', async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-zip-order-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const native = String.prototype.localeCompare;
  let locale = 'en-US';
  t.mock.method(String.prototype,'localeCompare',function(other,explicit,options) {
    return native.call(this,other,explicit ?? locale,options);
  });
  const files = ['z.txt','ä.txt','a.txt','å.txt'].map(path=>[path,{data:Buffer.from(path),mode:0o644}]);
  const first = await saveBundle(new Map(files),dir);
  locale = 'sv-SE';
  const second = await saveBundle(new Map(files.reverse()),dir);
  assert.equal(first.sha256,second.sha256);
  const zip = new AdmZip(await readFile(join(dir,second.filename)));
  assert.deepEqual(zip.getEntries().map(e=>e.entryName),['.plugway-manifest.json','a.txt','å.txt','ä.txt','z.txt']);
  assert(zip.getEntries().every(e=>e.header.made===0x0314));
});

test('GitHub import isolates skill bytes, preserves references and alias, produces pinned repeatable archives', async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-import-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const sha = 'a'.repeat(40);
  const archive = await tgz([
    ['SKILL.md','---\nname: root\ndescription: Root skill\n---\nRun.'],
    ['LICENSE','license'], ['references/details.md','Details'],
    ['alias/SKILL.md','---\nname: alias\ndescription: Alias\ndisable-model-invocation: true\n---\nCall the Skill tool with "root".'],
    ['alias/bin/run.js','void 0'],
  ]);
  const requests = [];
  t.mock.method(http,'pinnedHttpRequest',async url => {
    requests.push(url.href);
    if (url.hostname === 'api.github.com') return Response.json({sha});
    assert(url.href.endsWith('/tar.gz/' + sha));
    return new Response(archive);
  });
  const r = await buildSkillImport('https://github.com/owner/demo',dir);
  assert.equal(r.provenance.commit,sha);
  assert.match(r.revision,new RegExp('^'+sha+'-[a-f0-9]{64}$'));
  assert.equal(requests.length,2);
  const alias = r.skills.find(s=>s.key==='alias');
  assert.equal(alias.explicitOnly,true);
  assert.deepEqual(alias.dependencies,['root']);
  assert.equal(r.skills.find(s=>s.key==='root').references['references/details.md'],'Details');
  const artifact = r.artifacts.find(a=>a.skillKeys[0]==='root');
  const bytes = await readFile(join(dir,artifact.filename));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),artifact.sha256);
  const zip = new AdmZip(bytes);
  assert.equal(zip.getEntry('alias/bin/run.js'),null);
  const {files} = JSON.parse(zip.readAsText('.plugway-manifest.json'));
  for (const entry of files) assert.equal(createHash('sha256').update(zip.readFile(entry.path)).digest('hex'),entry.sha256);
  assert.deepEqual((await buildSkillImport('https://github.com/owner/demo',dir)).artifacts,r.artifacts);
});

test('native plugin import works without SKILL.md and preserves complete, separately scoped plugin directories', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'plugway-native-plugins-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sha = 'd'.repeat(40);
  const codex = JSON.stringify({ name: 'planner', description: 'Project planner', version: '1.0.0' });
  const claude = JSON.stringify({ name: 'planner-claude' });
  const entries = [
    ['LICENSE', 'license'],
    ['plugins/planner/.codex-plugin/plugin.json', codex],
    ['plugins/planner/.claude-plugin/plugin.json', claude],
    ['plugins/planner/.mcp.json', '{}'],
    ['plugins/planner/agents/writer.md', 'Writer'],
    ['plugins/planner/commands/plan.md', 'Build a plan'],
    ['plugins/planner/hooks/hooks.json', '{}'],
    ['plugins/planner/scripts/notify.sh', '#!/bin/sh\n', { mode: 0o755 }],
    ['plugins/planner/assets/data.bin', Buffer.from([0, 255, 128])],
    ['plugins/other/.claude-plugin/plugin.json', '{"name":"other"}'],
    ['plugins/other/scripts/private.sh', '#!/bin/sh\n'],
    ['unrelated.txt', 'Outside every plugin'],
  ];
  let archive = await tgz(entries);
  const requests = [];
  t.mock.method(http, 'pinnedHttpRequest', async url => {
    requests.push(url.href);
    return url.hostname === 'api.github.com' ? Response.json({ sha }) : new Response(archive);
  });

  const url = 'https://github.com/owner/demo';
  await assert.rejects(buildSkillImport(url, dir), /Nenhuma skill/);
  const pkg = await buildSkillImport(url, dir, [], true);
  assert.equal(pkg.sourceKey, 'plugin:github:owner/demo');
  assert.equal(pkg.skills.length, 2);
  const planner = pkg.skills.find(s => s.name === 'planner');
  assert.deepEqual(planner.plugin, [
    { client: 'codex', name: 'planner', manifestPath: '.codex-plugin/plugin.json' },
    { client: 'claude-code', name: 'planner-claude', manifestPath: '.claude-plugin/plugin.json' },
  ]);
  const artifact = pkg.artifacts.find(a => a.skillKeys.includes(planner.key));
  const zip = new AdmZip(await readFile(join(dir, artifact.filename)));
  for (const [file, content] of entries.filter(([file]) => file.startsWith('plugins/planner/'))) {
    assert.deepEqual(zip.readFile(file.slice('plugins/planner/'.length)), Buffer.from(content));
  }
  assert.equal((zip.getEntry('scripts/notify.sh').attr >>> 16) & 0o777, 0o755);
  assert.equal(zip.readAsText('LICENSE'), 'license');
  assert.equal(zip.getEntry('scripts/private.sh'), null);
  assert.equal(zip.getEntry('unrelated.txt'), null);

  const folder = await buildSkillImport(url + '/tree/stable/plugins/planner', dir, [], true);
  assert.equal(folder.sourceKey, 'plugin:github:owner/demo#plugins/planner');
  assert.equal(folder.skills[0].key, planner.key);
  assert.deepEqual(folder.artifacts, [artifact]);
  assert.ok(requests.some(url => url.endsWith('/commits/stable')));

  archive = await tgz(entries.map(([path, body, extra]) => [path, path.endsWith('/plan.md') ? 'Plan revision two' : body, extra]));
  const updated = await buildSkillImport(url, dir, [], true);
  assert.notEqual(updated.revision, pkg.revision);
  assert.equal(updated.skills.find(s => s.name === 'planner').key, planner.key);
  await assert.rejects(buildSkillImport('npx skills add owner/demo', dir, [], true), /URL pública/);
});

test('package metadata budget also applies across small individually valid skills',async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-budget-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const entries = [];
  const reference = Buffer.alloc(128 * 1024,'a');
  for (let n=0;n<5;n++) {
    entries.push(['skill'+n+'/SKILL.md','---\nname: skill'+n+'\ndescription: Test\n---\nRead references']);
    for(let i=0;i<16;i++) entries.push(['skill'+n+'/refs/'+i+'.md',reference]);
  }
  const archive = await tgz(entries);
  t.mock.method(http,'pinnedHttpRequest',async url=>url.hostname==='api.github.com' ?
    Response.json({sha:'b'.repeat(40)}):new Response(archive));
  await assert.rejects(buildSkillImport('https://github.com/owner/budget',dir),/8 MiB/);
});

const document = (name, body = 'Run.') => '---\nname: ' + name + '\ndescription: A skill\n---\n' + body;

test('explicit SKILL.md paths select only those files and exclude nested private roots from their ZIPs', async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-declared-files-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const archive = await tgz([
    ['.claude-plugin/plugin.json','{"skills":["./SKILL.md","./nested/SKILL.md"]}'],
    ['SKILL.md',document('root')],
    ['nested/SKILL.md',document('nested')],
    ['nested/private/SKILL.md',document('private')],
    ['nested/private/script.py','print("not published")'],
    ['other/SKILL.md',document('other')],
  ]);
  t.mock.method(http,'pinnedHttpRequest',async url => url.hostname === 'api.github.com'
    ? Response.json({sha:'e'.repeat(40)}) : new Response(archive));
  const pkg = await buildSkillImport('https://github.com/owner/explicit',dir);
  assert.deepEqual(pkg.skills.map(s=>s.key).sort(),['nested','root']);
  for (const a of pkg.artifacts) {
    const zip = new AdmZip(await readFile(join(dir,a.filename)));
    assert.deepEqual(zip.getEntries().map(e=>e.entryName).filter(p=>p.includes('private') || p.includes('other')),[]);
  }
});

test('string plugin root selects the installable copy and preserves its full script/data tree', async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-declared-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const archive = await tgz([
    ['.claude-plugin/plugin.json','{"skills":"./.claude/skills/"}'],
    ['.claude/skills/design/SKILL.md',document('design')],
    ['.claude/skills/design/scripts/search.py','print("canonical")'],
    ['.claude/skills/design/data/index.csv','name,category'],
    ['cli/assets/skills/design/SKILL.md',document('design')],
    ['cli/assets/skills/design/scripts/search.py','print("build input")'],
  ]);
  t.mock.method(http,'pinnedHttpRequest',async url => url.hostname === 'api.github.com'
    ? Response.json({sha:'f'.repeat(40)}) : new Response(archive));
  const pkg = await buildSkillImport('https://github.com/owner/copies',dir);
  assert.deepEqual(pkg.skills.map(s=>[s.key,s.sourcePath]),[['design','.claude/skills/design/SKILL.md']]);
  const zip = new AdmZip(await readFile(join(dir,pkg.artifacts[0].filename)));
  assert.equal(zip.readAsText('scripts/search.py'),'print("canonical")');
  assert.equal(zip.readAsText('data/index.csv'),'name,category');
});

test('homonyms have stable independent bundles, local aliases and fail-closed grants across split and collapse',async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-homonyms-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const a = ['a/skills/review/SKILL.md',document('review')];
  const b = ['b/skills/review/SKILL.md',document('review')];
  const local = ['a/skills/ask/SKILL.md',document('ask','Call the Skill tool with "review".')];
  const ambiguous = ['other/ask/SKILL.md',document('elsewhere','Call the Skill tool with "review".')];
  let archive = await tgz([a,local]);
  t.mock.method(http,'pinnedHttpRequest',async url => url.hostname === 'api.github.com'
    ? Response.json({sha:createHash('sha1').update(archive).digest('hex')}) : new Response(archive));
  const build = keys => buildSkillImport('https://github.com/owner/variants',dir,keys);
  assert.equal((await build()).skills.find(s=>s.name==='review').key,'review');
  archive = await tgz([b,local,ambiguous,a]);
  const split = await build();
  const keyAt = path => split.skills.find(s=>s.sourcePath===path).key;
  const aKey = keyAt(a[0]), bKey = keyAt(b[0]);
  assert.match(aKey,/^review@[a-f0-9]{64}$/);
  assert.notEqual(aKey,bKey);
  assert(split.skills.every(s=>s.key!=='review'));
  assert.deepEqual(split.skills.find(s=>s.name==='ask').dependencies,[aKey]);
  assert.deepEqual(split.skills.find(s=>s.name==='elsewhere').dependencies,['review']);
  const artifacts = [aKey,bKey].map(k=>split.artifacts.find(ar=>ar.skillKeys[0]===k));
  assert.notEqual(artifacts[0].sha256,artifacts[1].sha256);
  for (const [i,path] of [a[0],b[0]].entries()) {
    const zip = new AdmZip(await readFile(join(dir,artifacts[i].filename)));
    assert.equal(JSON.parse(zip.readAsText('.plugway-manifest.json')).sourcePath,path);
  }
  const history = split.skills.map(({key,sourcePath})=>({key,sourcePath,commit:split.provenance.commit}));
  archive = await tgz([b,ambiguous]);
  const collapsed = await build(history);
  assert.equal(collapsed.skills.find(s=>s.name==='review').key,bKey);
  assert.deepEqual(collapsed.skills.find(s=>s.name==='elsewhere').dependencies,[bKey]);
  archive = await tgz([a,b]);
  assert.deepEqual((await build(history)).skills.map(s=>s.key).sort(),[aKey,bKey].sort());
});

test('one homonym replacing another never inherits the old grant; legacy bare names require proof',async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-singleton-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const sha = 'c'.repeat(40);
  const archive = await tgz([['mobile/review/SKILL.md',document('review')]]);
  t.mock.method(http,'pinnedHttpRequest',async url => url.hostname === 'api.github.com'
    ? Response.json({sha}) : new Response(archive));
  async function build(history) {
    return (await buildSkillImport('https://github.com/owner/removed-path',dir,history)).skills[0].key;
  }
  const known = {key:'review',sourcePath:'mobile/review/SKILL.md',commit:'0'.repeat(40)};
  assert.equal(await build([known]),'review');
  const old = {...known,sourcePath:'desktop/review/SKILL.md'};
  assert.match(await build([old]),/^review@/);
  const legacy = {...known,sourcePath:null};
  assert.match(await build([legacy]),/^review@/);
  assert.equal(await build([{...legacy,commit:sha}]),'review');
  assert.equal(await build([known,legacy]),'review');
  assert.match(await build([old,{...legacy,commit:sha}]),/^review@/);
});

test('generic revision identifies the selected catalog and archive bytes independently of tar entry order',async t => {
  const dir = await mkdtemp(join(tmpdir(),'plugway-fingerprint-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const sha = 'd'.repeat(40);
  let archive;
  t.mock.method(http,'pinnedHttpRequest',async url => url.hostname === 'api.github.com'
    ? Response.json({sha}) : new Response(archive));
  const a = ['a/SKILL.md',document('one')], b = ['b/SKILL.md',document('two')];
  async function build(entries,history=[]) {
    archive = await tgz(entries);
    const result = await buildSkillImport('https://github.com/owner/manifest',dir,history);
    assert.equal(result.provenance.commit,sha);
    return result.revision;
  }
  const both = await build([a,b]);
  assert.equal(both,await build([b,a]));
  assert.notEqual(both,await build([a,b,['.claude-plugin/plugin.json','{"skills":"a/"}']]));
  assert.notEqual(both,await build([a,b,['a/script.py','print(1)']]));
  assert.notEqual(both,await build([a,b],[{key:'one',sourcePath:'old/SKILL.md',commit:sha}]));
});

test('URL de pasta do GitHub importa só a pasta, com identidade própria', async t => {
  const { sourceKeyOf } = require('../apps/api/dist/skills/importer-source');
  const parsed = parseSource('https://github.com/Org/Big-Skills/tree/main/skills/devops/');
  assert.deepEqual(parsed, { repo: 'org/big-skills', ref: 'main', path: 'skills/devops' });
  assert.equal(sourceKeyOf(parsed), 'github:org/big-skills#skills/devops');
  assert.equal(sourceKeyOf(parseSource('https://github.com/org/big-skills')), 'github:org/big-skills');
  for (const bad of ['https://github.com/o/r/tree/main/../x', 'https://github.com/o/r/tree/main/a/./b', 'https://github.com/o/r/tree/ma%2Fin/x', 'https://github.com/o/r/blob/main/x']) {
    assert.throws(() => parseSource(bad), bad);
  }

  const dir = await mkdtemp(join(tmpdir(), 'plugway-import-path-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sha = 'b'.repeat(40);
  const md = (name) => `---\nname: ${name}\ndescription: ${name}\n---\nRun.`;
  const archive = await tgz([
    ['LICENSE', 'license'],
    ['.claude-plugin/plugin.json', JSON.stringify({ skills: ['./other/'] })],
    ['skills/devops/deploy/SKILL.md', md('deploy')],
    ['skills/devops/rollback/SKILL.md', md('rollback')],
    ['skills/design/figma/SKILL.md', md('figma')],
  ]);
  const refs = [];
  t.mock.method(http, 'pinnedHttpRequest', async (url) => {
    if (url.hostname === 'api.github.com') { refs.push(url.pathname); return Response.json({ sha }); }
    return new Response(archive);
  });
  const result = await buildSkillImport('https://github.com/org/big-skills/tree/main/skills/devops', dir);
  assert.deepEqual(result.skills.map((s) => s.key).sort(), ['deploy', 'rollback']);
  assert.equal(result.sourceKey, 'github:org/big-skills#skills/devops');
  assert.equal(result.name, 'org/big-skills/skills/devops');
  assert.equal(result.provenance.path, 'skills/devops');
  assert.ok(refs[0].endsWith('/commits/main'), 'usa a ref da URL');
});

test('nenhuma skill, manifesto quebrado e mais de 256', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'plugway-import-count-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sha = 'c'.repeat(40);
  let archive;
  t.mock.method(http, 'pinnedHttpRequest', async (url) => (url.hostname === 'api.github.com' ? Response.json({ sha }) : new Response(archive)));

  archive = await tgz([['README.md', 'sem skills']]);
  await assert.rejects(buildSkillImport('https://github.com/o/empty', dir), /Nenhuma skill encontrada/);

  // Manifesto quebrado (caminho declarado sem skill, como em morluto/rea): usa os SKILL.md do repositório.
  archive = await tgz([['.claude-plugin/plugin.json', JSON.stringify({ skills: './skills' })], ['.agents/skills/real/SKILL.md', '---\nname: real\ndescription: d\n---\nx']]);
  const fallback = await buildSkillImport('https://github.com/o/manifest', dir);
  assert.deepEqual(fallback.skills.map((s) => [s.key, s.sourcePath]), [['real', '.agents/skills/real/SKILL.md']]);

  archive = await tgz(Array.from({ length: 257 }, (_, i) => [`s${i}/SKILL.md`, `---\nname: s${i}\ndescription: d\n---\nx`]));
  await assert.rejects(buildSkillImport('https://github.com/o/huge', dir), /tem 257 skills e o limite por importação é 256\. Importe uma pasta/);
});

test('streaming disk-staged import matches in-memory bytes and reads cleanly via core skill-files', async t => {
  const { listSkillFiles, getSkillFile } = require('@plugway/core/dist/skill-files');
  const { MAX_BUNDLE_BYTES, MAX_REPO_DOWNLOAD_MIB, MAX_TAR_UNCOMPRESSED_BYTES } = require('../apps/api/dist/skills/importer-archive');
  assert.equal(MAX_REPO_DOWNLOAD_MIB, 1536);
  assert.equal(MAX_TAR_UNCOMPRESSED_BYTES, 2048 * 1024 * 1024);
  assert.equal(MAX_BUNDLE_BYTES, 1536 * 1024 * 1024);

  const dir = await mkdtemp(join(tmpdir(), 'plugway-staged-import-'));
  const stage = await mkdtemp(join(tmpdir(), 'plugway-staged-raw-'));
  const previousArtifactDir = process.env.SKILL_ARTIFACT_DIR;
  process.env.SKILL_ARTIFACT_DIR = dir;
  t.after(async () => {
    if (previousArtifactDir === undefined) delete process.env.SKILL_ARTIFACT_DIR;
    else process.env.SKILL_ARTIFACT_DIR = previousArtifactDir;
    await rm(dir, { recursive: true, force: true });
    await rm(stage, { recursive: true, force: true });
  });

  const media = Buffer.from('00000018667479706d703432', 'hex');
  const script = Buffer.from('#!/bin/sh\necho "hello"\n'.repeat(200));
  const archive = await tgz([
    ['SKILL.md', '---\nname: media-skill\ndescription: Skill with media and scripts\n---\nUse assets.'],
    ['assets/clip.mp4', media],
    ['assets/empty.txt', ''],
    ['scripts/run.sh', script, { mode: 0o755 }],
  ]);

  const inMemFiles = await readTar(archive);
  const stagedFiles = await readTar(archive, () => true, stage);
  const memArtifact = await saveBundle(inMemFiles, dir);
  const stagedArtifact = await saveBundle(stagedFiles, dir);
  assert.equal(stagedArtifact.sha256, memArtifact.sha256);
  assert.equal(stagedArtifact.size, memArtifact.size);

  const zip = new AdmZip(await readFile(join(dir, stagedArtifact.filename)));
  assert.equal(zip.getEntry('assets/clip.mp4').header.method, 0);
  assert.equal(zip.getEntry('scripts/run.sh').header.method, 8);
  assert.equal(zip.getEntry('assets/empty.txt').header.method, 0);

  const listed = await listSkillFiles(stagedArtifact);
  assert.equal(listed.total, 5);
  assert.deepEqual((await getSkillFile(stagedArtifact, 'assets/clip.mp4')).bytes, media);
  assert.deepEqual((await getSkillFile(stagedArtifact, 'scripts/run.sh')).bytes, script);
  assert.deepEqual((await getSkillFile(stagedArtifact, 'assets/empty.txt')).bytes, Buffer.alloc(0));
});

test('fetchStream enforces compressed download byte limits without buffering', async t => {
  const { fetchStream } = require('../apps/api/dist/skills/importer-source');
  const overTwoMiB = Buffer.alloc(2 * 1024 * 1024 + 1024, 0x41);
  t.mock.method(http, 'pinnedHttpRequest', async () => new Response(overTwoMiB));
  const stream = await fetchStream('https://codeload.github.com/o/r/tar.gz/abc', 1, AbortSignal.timeout(5000));
  await assert.rejects(async () => {
    for await (const _chunk of stream) { /* consume */ }
  }, /Download excede o limite de tamanho/);
});
