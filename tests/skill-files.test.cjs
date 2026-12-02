const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { mkdtemp, writeFile, readFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const AdmZip = require('adm-zip');
const { ZipFile } = require('yauzl');
const { getSkillFile, getSkillFileMetadata, listSkillFiles, SkillFileError } = require('@plugway/core/dist/skill-files');

const manifestName = '.plugway-manifest.json';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hasCode = code => error => error instanceof SkillFileError && error.code === code;

async function fixture(t, files, changeRows) {
  const directory = await mkdtemp(join(tmpdir(), 'plugway-skill-files-'));
  const original = process.env.SKILL_ARTIFACT_DIR;
  process.env.SKILL_ARTIFACT_DIR = directory;
  t.after(async () => {
    if (original === undefined) delete process.env.SKILL_ARTIFACT_DIR;
    else process.env.SKILL_ARTIFACT_DIR = original;
    await rm(directory, { recursive: true, force: true });
  });
  const zip = new AdmZip();
  const rows = Object.entries(files).map(([path, bytes]) => {
    zip.addFile(path, bytes);
    return { path, size: bytes.length, sha256: digest(bytes) };
  });
  if (changeRows) changeRows(rows);
  const manifest = Buffer.from(JSON.stringify({ files: rows }));
  zip.addFile(manifestName, manifest);
  const bytes = zip.toBuffer();
  const sha256 = digest(bytes);
  const filename = sha256 + '.zip';
  const diskPath = join(directory, filename);
  await writeFile(diskPath, bytes);
  return { artifact: { filename, sha256, size: bytes.length }, manifest, diskPath };
}

test('paginates all archive entries and preserves exact text, empty and binary bytes', async t => {
  const files = {
    'references/gráde.txt': Buffer.from('\ufeffolá\r\n', 'utf8'),
    'assets/empty': Buffer.alloc(0),
    'scripts/start.py': Buffer.from('# run\n'),
    'bin/tool.exe': randomBytes(2 * 1024 * 1024 + 1),
  };
  const { artifact, manifest } = await fixture(t, files);
  const first = await listSkillFiles(artifact, { limit: 2 });
  assert.equal(first.offset, 0);
  assert.equal(first.total, 5);
  const all = [...first.files];
  let cursor = first.nextOffset;
  while (cursor !== null) {
    const page = await listSkillFiles(artifact, { offset: cursor, limit: 2 });
    all.push(...page.files);
    cursor = page.nextOffset;
  }
  const original = { ...files, [manifestName]: manifest };
  assert.deepEqual(all.map(f => f.path), Object.keys(original).sort());
  for (const meta of all) {
    const expected = original[meta.path];
    assert.deepEqual(meta, { path: meta.path, size: expected.length, sha256: digest(expected) });
    const { bytes, ...readMeta } = await getSkillFile(artifact, './' + meta.path);
    assert.deepEqual(readMeta, meta);
    assert.deepEqual(bytes, expected);
  }
  const beyond = await listSkillFiles(artifact, { offset: 10000 });
  assert.deepEqual(beyond, { files: [], offset: 10000, total: 5, nextOffset: null });
});

test('reuses verified manifest and inflated bytes across interleaved file requests', async t => {
  const executable = randomBytes(512 * 1024);
  const { artifact } = await fixture(t, { 'runtime/node.exe': executable, 'README.md': Buffer.from('info') });
  const read = t.mock.method(ZipFile.prototype, 'openReadStreamPromise');
  assert.deepEqual(await getSkillFileMetadata(artifact, 'node.exe'), {
    path: 'runtime/node.exe', size: executable.length, sha256: digest(executable),
  });
  assert.deepEqual(read.mock.calls.map(call => call.arguments[0].fileName), [manifestName]);
  await listSkillFiles(artifact, { limit: 1 });
  await listSkillFiles(artifact, { offset: 1 });
  await getSkillFile(artifact, 'node.exe');
  await getSkillFile(artifact, 'README.md');
  await getSkillFile(artifact, 'runtime/node.exe');
  assert.deepEqual(read.mock.calls.map(call => call.arguments[0].fileName), [manifestName, 'runtime/node.exe', 'README.md']);
});

test('resolves exact paths and unique basenames; rejects ambiguous or unsafe paths', async t => {
  const marker = Buffer.from('test');
  const { artifact } = await fixture(t, { 'en/notes.md': marker, 'pt/notes.md': marker, 'refs/item': marker });
  assert.equal((await getSkillFile(artifact, 'item')).path, 'refs/item');
  assert.equal((await getSkillFile(artifact, 'pt/notes.md')).path, 'pt/notes.md');
  await assert.rejects(getSkillFile(artifact, 'notes.md'), e =>
    hasCode('AMBIGUOUS')(e) && e.message.includes('en/notes.md') && e.message.includes('pt/notes.md'));
  await assert.rejects(getSkillFile(artifact, 'another/item'), hasCode('NOT_FOUND'));
  await assert.rejects(getSkillFileMetadata(artifact, 'notes.md'), hasCode('AMBIGUOUS'));
  await assert.rejects(getSkillFileMetadata(artifact, '../notes.md'), hasCode('INVALID_PATH'));
  for (const invalid of ['../item', '/item', 'C:/item', 'folder\\item', 'refs//item', '', null]) {
    await assert.rejects(getSkillFile(artifact, invalid), hasCode('INVALID_PATH'));
  }
  for (const invalid of [{ offset: -1 }, { limit: 0 }, { limit: 101 }, { offset: 1.5 }]) {
    await assert.rejects(listSkillFiles(artifact, invalid), hasCode('INVALID_PAGE'));
  }
  await assert.rejects(listSkillFiles({ ...artifact, filename: '../elsewhere.zip' }), hasCode('UNAVAILABLE'));
});

test('rechecks disk state after a cache hit and hides storage paths on corruption or removal', async t => {
  const { artifact, diskPath } = await fixture(t, { 'refs/item': Buffer.from('cached') });
  await getSkillFile(artifact, 'item');
  const changed = await readFile(diskPath);
  changed[0] ^= 1;
  await writeFile(diskPath, changed);
  await assert.rejects(getSkillFile(artifact, 'item'), hasCode('UNAVAILABLE'));
  await rm(diskPath);
  await assert.rejects(listSkillFiles(artifact), e => hasCode('UNAVAILABLE')(e) && !e.message.includes(diskPath));
});

test('checks each file against its manifest SHA before delivering bytes', async t => {
  const { artifact } = await fixture(t, { 'refs/item': Buffer.from('actual') }, rows => {
    rows[0].sha256 = digest('incorrect');
  });
  await assert.rejects(getSkillFile(artifact, 'item'), hasCode('UNAVAILABLE'));
});

test('rejects a manifest which omits an entry from its inventory', async t => {
  const { artifact } = await fixture(t, { 'refs/item': Buffer.from('actual') }, rows => rows.pop());
  await assert.rejects(listSkillFiles(artifact), hasCode('UNAVAILABLE'));
});

test('caps the pending queue and recovers after it drains', async t => {
  const { artifact } = await fixture(t, { 'data.bin': randomBytes(64) });
  const results = await Promise.allSettled(Array.from({ length: 17 }, () => listSkillFiles(artifact)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 16);
  assert(hasCode('BUSY')(results[16].reason));
  assert.equal((await listSkillFiles(artifact)).total, 2);
});
