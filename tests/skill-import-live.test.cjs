// Opt-in because import contacts public registries and the local step runs the pinned upstream binaries.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, readFile, writeFile, rm, access, symlink } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, sep } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const AdmZip = require('adm-zip');
const { buildSkillImport } = require('../apps/api/dist/skills/importer');
const exec = promisify(execFile);

test('Windows distributions prepare GSD and run the Impeccable detector without client-side installation', {
  skip: process.platform !== 'win32' || process.env.PLUGWAY_VERIFY_SKILL_DISTRIBUTIONS !== '1',
  timeout: 600000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(),'plugway-distributions-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const dir = join(root,'downloads');
  const previousDirectory = process.env.SKILL_ARTIFACT_DIR;
  process.env.SKILL_ARTIFACT_DIR = dir;
  t.after(() => {
    if (previousDirectory === undefined) delete process.env.SKILL_ARTIFACT_DIR;
    else process.env.SKILL_ARTIFACT_DIR = previousDirectory;
  });
  const gsd = await buildSkillImport('npx @opengsd/gsd-core@1.24.0',dir);
  const imp = await buildSkillImport('npx impeccable@4.13.0 install',dir);
  assert(gsd.artifacts[0].skillKeys.includes('gsd-new-project'));
  assert.equal(imp.artifacts.length,2);
  async function extract(artifact) {
    const data = await readFile(join(dir,artifact.filename));
    assert.equal(createHash('sha256').update(data).digest('hex'),artifact.sha256);
    const bundle = await mkdtemp(join(root,'bundle-'));
    new AdmZip(data).extractAllTo(bundle);
    return bundle;
  }
  const gsdDir = await extract(gsd.artifacts[0]);
  const portableNode = join(gsdDir,'runtime/node.exe');
  const { getSkillFile } = require('../packages/core/dist/skill-files');
  const executable = await getSkillFile(gsd.artifacts[0], 'runtime/node.exe');
  const expectedNodeHash = createHash('sha256').update(await readFile(portableNode)).digest('hex');
  assert.equal(executable.sha256, expectedNodeHash);
  assert.equal(createHash('sha256').update(executable.bytes).digest('hex'), expectedNodeHash);
  const junctionProject = await mkdtemp(join(root,'junction-'));
  await symlink(dir, join(junctionProject,'.plugway'),'junction');
  await assert.rejects(exec(portableNode,[join(gsdDir,'prepare-gsd.cjs'),'codex'],{cwd:junctionProject}),
    e => e.stderr.includes('Diretório local inseguro'));
  const guard = join(root,'deny-network.cjs');
  await writeFile(guard,"require('node:net').Socket.prototype.connect = function () { throw new Error('offline test'); };");
  for (const client of ['codex','claude-code']) {
    const project = join(root,client);
    await mkdir(project);
    const user = join(project,'.test-home');
    const env = { ...process.env, USERPROFILE:user, HOME:user, GSD_HOME:user, npm_config_offline:'true',
      NODE_OPTIONS:'--require="' + guard.split(sep).join('/') + '"' };
    const {stdout} = await exec(portableNode,[join(gsdDir,'prepare-gsd.cjs'),client],{cwd:project,env,timeout:160000});
    const runtime = stdout.match(/^GSD runtime: (.+)$/m)?.[1].trim();
    assert(runtime && runtime.startsWith(join(project,'.plugway','generated') + sep));
    const entry = client === 'codex' ? 'skills/gsd-new-project/SKILL.md' : 'commands/gsd-new-project.md';
    await access(join(runtime,entry));
    const init = await exec(portableNode,[join(runtime,'gsd-core/bin/gsd-tools.cjs'),'query','init.new-project'],{cwd:project,env});
    assert.equal(JSON.parse(init.stdout).project_exists,false);
    const engine = await extract(imp.artifacts.find(a=>a.client===client));
    await writeFile(join(project,'sample.css'),'.card { font-family: Inter, sans-serif; }');
    await assert.rejects(exec(join(engine,'scripts/bin/windows-x64/impeccable.exe'),['detect','--json','sample.css'],{cwd:project}), error =>
      error.code === 2 && JSON.parse(error.stdout).some(finding => finding.antipattern === 'overused-font'));
  }
});
