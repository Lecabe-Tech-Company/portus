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
  assert.equal(r.revision,sha);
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
