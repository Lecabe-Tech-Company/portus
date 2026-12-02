const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Zip = require('adm-zip');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const script = path.resolve(__dirname, '../apps/web/public/skills/prepare-windows.ps1');
test('Windows preparation verifies and reuses the archive, replaces changed package files and preserves work', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plugway-skill-check-'));
  try {
    const data = Buffer.from('skill instructions');
    const zip = new Zip();
    zip.addFile('references/guide.md', data);
    zip.addFile('.plugway-manifest.json', Buffer.from(JSON.stringify({
      files: [{path: 'references/guide.md', size: data.length, sha256: digest(data)}],
    })));
    const bytes = zip.toBuffer();
    const sha = digest(bytes);
    const archives = path.join(dir, '.plugway', 'archives');
    mkdirSync(archives, {recursive: true});
    writeFileSync(path.join(archives, sha + '.zip'), bytes);
    writeFileSync(path.join(dir, 'user-plan.md'), 'keep');
    const env = {...process.env};
    // Windows PowerShell must discover its own modules when launched by a PowerShell 7 host.
    if (process.platform === 'win32') delete env.PSModulePath;
    const prepare = () => execFileSync(process.platform === 'win32' ? 'powershell.exe' : 'pwsh',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Url', 'http://127.0.0.1:1/expired',
       '-Sha256', sha, '-SkillFolder', 'sample', '-Revision', 'rev1', '-Variant', 'codex-win32-x64'],
      {cwd: dir, env, encoding: 'utf8', windowsHide: true}).trim();
    const first = prepare();
    assert.equal(readFileSync(path.join(first, 'references/guide.md'), 'utf8'), data.toString());
    assert.equal(prepare(), first);
    writeFileSync(path.join(first, 'references/guide.md'), 'changed');
    const second = prepare();
    assert.notEqual(second, first);
    assert.equal(readFileSync(path.join(second, 'references/guide.md'), 'utf8'), data.toString());
    assert.equal(readFileSync(path.join(dir, 'user-plan.md'), 'utf8'), 'keep');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
