const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const Zip = require('adm-zip');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const script = path.resolve(__dirname, '../apps/web/public/skills/prepare-windows.ps1');
const windows = process.platform === 'win32';
const shell = windows ? 'powershell.exe' : 'pwsh';
const env = {...process.env};
if (windows) delete env.PSModulePath;
const optional = !windows && spawnSync(shell, ['-Version']).error?.code === 'ENOENT' ? 'pwsh unavailable on this host' : false;

const variant = dir => path.join(dir, '.plugway','skills','sample','rev1','codex-win32-x64');
function cache(dir, name, content, fileHash = digest(content)) {
  const zip = new Zip();
  zip.addFile(name, content);
  zip.addFile('.plugway-manifest.json', Buffer.from(JSON.stringify({ files: [
    { path: name, size: content.length, sha256: fileHash },
  ] })));
  const bytes = zip.toBuffer();
  const sha = digest(bytes);
  const archives = path.join(dir, '.plugway', 'archives');
  mkdirSync(archives, {recursive: true});
  writeFileSync(path.join(archives, sha + '.zip'), bytes);
  return sha;
}

function prepare(dir, sha, forceLegacy = false) {
  const args = ['-File', script, '-Url', 'http://127.0.0.1:1/expired', '-Sha256', sha,
    '-SkillFolder', 'sample', '-Revision', 'rev1', '-Variant', 'codex-win32-x64'];
  // The switch is local to the test process and leaves registry settings unchanged.
  const command = forceLegacy ? ['-Command', `[AppContext]::SetSwitch('Switch.System.IO.BlockLongPaths',$true); & $env:TEST_PREPARE_SCRIPT -Url http://127.0.0.1:1/expired -Sha256 $env:TEST_PREPARE_SHA -SkillFolder sample -Revision rev1 -Variant codex-win32-x64`] : args;
  return execFileSync(shell, ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass', ...command], {
    cwd: dir, env: {...env, TEST_PREPARE_SCRIPT:script, TEST_PREPARE_SHA:sha}, encoding:'utf8', windowsHide:true, stdio:'pipe',
  }).trim();
}

test('Windows preparation verifies and reuses the archive, replaces changed package files and preserves work', {skip:optional}, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plugway-skill-check-'));
  try {
    const data = Buffer.from('skill instructions');
    const sha = cache(dir, 'references/guide.md', data);
    writeFileSync(path.join(dir, 'user-plan.md'), 'keep');
    const first = prepare(dir, sha);
    assert.equal(readFileSync(path.join(first, 'references/guide.md'), 'utf8'), data.toString());
    assert.equal(prepare(dir, sha), first);
    writeFileSync(path.join(first, 'references/guide.md'), 'changed');
    const second = prepare(dir, sha);
    assert.notEqual(second, first);
    assert.equal(readFileSync(path.join(second, 'references/guide.md'), 'utf8'), data.toString());
    assert.equal(readFileSync(path.join(dir, 'user-plan.md'), 'utf8'), 'keep');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('failed extraction removes only owned staging and retry uses the verified archive', {skip:optional}, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plugway-retry-'));
  try {
    const data = Buffer.from('contents');
    const bad = cache(dir, 'references/test.md', data, digest(Buffer.from('wrong')));
    const foreign = path.join(variant(dir), 'staging-other-process');
    mkdirSync(foreign, {recursive:true});
    writeFileSync(path.join(foreign, 'notes'), 'keep');
    assert.throws(() => prepare(dir, bad), /Extracted file integrity check failed/);
    assert.deepEqual(readdirSync(variant(dir)), ['staging-other-process']);
    assert.equal(readFileSync(path.join(foreign, 'notes'),'utf8'), 'keep');
    const good = cache(dir, 'references/test.md', data);
    const extracted = prepare(dir, good);
    assert.equal(prepare(dir, good), extracted);
    assert.deepEqual(readFileSync(path.join(extracted, 'references/test.md')), data);
  } finally { rmSync(dir, {recursive:true,force:true}); }
});

test('Windows PowerShell 5.1 supports a deep workspace or reports the path limit before extraction', {skip:!windows}, () => {
  const root = mkdtempSync(path.join(tmpdir(), 'plugway-deep-'));
  try {
    const dir = path.join(root, 'workspace-'.repeat(5));
    const name = 'references/' + 'long-reference/'.repeat(9) + 'guide.md';
    const data = Buffer.from('guide');
    const sha = cache(dir, name, data);
    assert(path.join(variant(dir), sha, name).length > 260);
    assert.throws(() => prepare(dir, sha, true), /Move the project to a shorter root/);
    assert(!existsSync(variant(dir)) || readdirSync(variant(dir)).length === 0);
    try {
      const extracted = prepare(dir, sha);
      assert.deepEqual(readFileSync(path.join(extracted, name)), data);
      assert.equal(prepare(dir, sha), extracted);
    } catch (error) {
      assert.match(error.message, /Move the project to a shorter root/);
    }
  } finally { rmSync(root, {recursive:true,force:true}); }
});
