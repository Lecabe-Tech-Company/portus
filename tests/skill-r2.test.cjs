const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createHash, createHmac, randomBytes, randomUUID } = require('node:crypto');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  getSkillFile,
  getSkillObjectStream,
  headSkillObject,
  isSkillR2Enabled,
  listSkillFiles,
  presignSkillDownload,
  SkillFileError,
  skillR2Config,
  uploadSkillObject,
} = require('@plugway/core');
const { saveBundle } = require('../apps/api/dist/skills/importer-archive');

const ACCESS_KEY = 'test-r2-access-key';
const SECRET_KEY = 'test-r2-secret-key';
const BUCKET = 'plugway-skills';
const REGION = 'auto';

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

function signingKey(dateStamp) {
  const kDate = hmac('AWS4' + SECRET_KEY, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
}

function verifySigV4(req, bodyBuffer, url) {
  const auth = req.headers.authorization;
  if (auth) {
    const match = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([a-f0-9]{64})$/.exec(auth);
    assert.ok(match, 'invalid Authorization header: ' + auth);
    const [, accessKey, dateStamp, region, signedHeaders, sig] = match;
    assert.equal(accessKey, ACCESS_KEY);
    assert.equal(region, REGION);
    const payloadHash = req.headers['x-amz-content-sha256'];
    assert.equal(payloadHash, sha256Hex(bodyBuffer));
    const query = [...url.searchParams.entries()]
      .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)])
      .sort(([ka, va], [kb, vb]) => (ka < kb ? -1 : ka > kb ? 1 : va < vb ? -1 : va > vb ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('&');
    const headerList = signedHeaders.split(';');
    const canonicalHeaders = headerList.map(h => `${h}:${String(req.headers[h] ?? '').trim()}\n`).join('');
    const canonicalRequest = [req.method, url.pathname, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], scope, sha256Hex(canonicalRequest)].join('\n');
    const expected = createHmac('sha256', signingKey(dateStamp)).update(stringToSign).digest('hex');
    assert.equal(sig, expected, 'header SigV4 mismatch');
    return;
  }

  const sig = url.searchParams.get('X-Amz-Signature');
  assert.ok(sig, 'missing SigV4 header or presigned query');
  const credential = url.searchParams.get('X-Amz-Credential');
  const [accessKey, dateStamp, region, service, term] = credential.split('/');
  assert.equal(accessKey, ACCESS_KEY);
  assert.equal(region, REGION);
  assert.equal(service, 's3');
  assert.equal(term, 'aws4_request');
  const signedHeaders = url.searchParams.get('X-Amz-SignedHeaders');
  const query = [...url.searchParams.entries()]
    .filter(([k]) => k !== 'X-Amz-Signature')
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)])
    .sort(([ka, va], [kb, vb]) => (ka < kb ? -1 : ka > kb ? 1 : va < vb ? -1 : va > vb ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalHeaders = signedHeaders.split(';').map(h => `${h}:${String(req.headers[h] ?? '').trim()}\n`).join('');
  const canonicalRequest = [req.method, url.pathname, query, canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', url.searchParams.get('X-Amz-Date'), scope, sha256Hex(canonicalRequest)].join('\n');
  const expected = createHmac('sha256', signingKey(dateStamp)).update(stringToSign).digest('hex');
  assert.equal(sig, expected, 'presigned SigV4 mismatch');
}

async function startMockR2(t) {
  const objects = new Map();
  const uploads = new Map();
  const stats = { heads: 0, puts: 0, gets: 0, rangeGets: 0, bytesSent: 0, multipartAborts: 0, failPartNumber: 0 };

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, `http://${req.headers.host}`);
      verifySigV4(req, body, url);

      const prefix = '/' + BUCKET + '/';
      assert.ok(url.pathname.startsWith(prefix), 'unexpected path ' + url.pathname);
      const key = decodeURIComponent(url.pathname.slice(prefix.length));

      if (req.method === 'HEAD') {
        stats.heads++;
        const obj = objects.get(key);
        if (!obj) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-length': String(obj.data.length), etag: obj.etag });
        res.end();
        return;
      }

      if (req.method === 'POST' && url.searchParams.has('uploads')) {
        const uploadId = randomUUID();
        uploads.set(uploadId, { key, parts: new Map() });
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(`<InitiateMultipartUploadResult><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`);
        return;
      }

      if (req.method === 'PUT' && url.searchParams.has('uploadId')) {
        const uploadId = url.searchParams.get('uploadId');
        const partNumber = Number(url.searchParams.get('partNumber'));
        if (stats.failPartNumber === partNumber) {
          res.writeHead(500);
          res.end('injected failure');
          return;
        }
        const upload = uploads.get(uploadId);
        assert.ok(upload && upload.key === key);
        const etag = `"${createHash('md5').update(body).digest('hex')}"`;
        upload.parts.set(partNumber, { data: body, etag });
        stats.puts++;
        res.writeHead(200, { etag });
        res.end();
        return;
      }

      if (req.method === 'POST' && url.searchParams.has('uploadId')) {
        const uploadId = url.searchParams.get('uploadId');
        const upload = uploads.get(uploadId);
        assert.ok(upload && upload.key === key);
        const ordered = [...upload.parts.entries()].sort(([a], [b]) => a - b).map(([, p]) => p.data);
        const data = Buffer.concat(ordered);
        const etag = `"${createHash('md5').update(data).digest('hex')}-${ordered.length}"`;
        objects.set(key, { data, etag });
        uploads.delete(uploadId);
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(`<CompleteMultipartUploadResult><ETag>${etag}</ETag></CompleteMultipartUploadResult>`);
        return;
      }

      if (req.method === 'DELETE' && url.searchParams.has('uploadId')) {
        const uploadId = url.searchParams.get('uploadId');
        uploads.delete(uploadId);
        stats.multipartAborts++;
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'PUT') {
        stats.puts++;
        const etag = `"${createHash('md5').update(body).digest('hex')}"`;
        objects.set(key, { data: body, etag });
        res.writeHead(200, { etag });
        res.end();
        return;
      }

      if (req.method === 'GET') {
        const obj = objects.get(key);
        if (!obj) { res.writeHead(404); res.end(); return; }
        const disp = url.searchParams.get('response-content-disposition');
        const ctype = url.searchParams.get('response-content-type') || 'application/octet-stream';
        const range = req.headers.range;
        if (range) {
          const match = /^bytes=(\d+)-(\d+)$/.exec(range);
          assert.ok(match, 'bad range: ' + range);
          const start = Number(match[1]);
          const end = Number(match[2]);
          const slice = obj.data.subarray(start, end + 1);
          stats.rangeGets++;
          stats.bytesSent += slice.length;
          res.writeHead(206, {
            'content-length': String(slice.length),
            'content-range': `bytes ${start}-${end}/${obj.data.length}`,
            'content-type': ctype,
            etag: obj.etag,
          });
          res.end(slice);
          return;
        }
        stats.gets++;
        stats.bytesSent += obj.data.length;
        res.writeHead(200, {
          'content-length': String(obj.data.length),
          'content-type': ctype,
          etag: obj.etag,
          ...(disp && { 'content-disposition': disp }),
        });
        res.end(obj.data);
        return;
      }

      res.writeHead(405);
      res.end();
    } catch (err) {
      res.writeHead(400);
      res.end(String(err));
    }
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const endpoint = `http://127.0.0.1:${port}`;
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { endpoint, objects, uploads, stats };
}

function setR2Env(t, values) {
  const keys = [
    'SKILL_R2_ENDPOINT', 'SKILL_R2_BUCKET', 'SKILL_R2_ACCESS_KEY_ID',
    'SKILL_R2_SECRET_ACCESS_KEY', 'SKILL_R2_PREFIX', 'SKILL_R2_REGION', 'SKILL_ARTIFACT_DIR',
  ];
  const prev = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) {
    if (values[k] === undefined) delete process.env[k];
    else process.env[k] = values[k];
  }
  t.after(() => {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  });
}

test('partial R2 configuration fails loudly instead of silently falling back to local disk', t => {
  setR2Env(t, { SKILL_R2_BUCKET: 'only-bucket' });
  assert.throws(() => skillR2Config(), /Configuração do Cloudflare R2 incompleta/);
  assert.throws(() => isSkillR2Enabled(), /Configuração do Cloudflare R2 incompleta/);
});

test('R2 uploads (single + multipart + dedupe + abort), presigned downloads, and Range reads work end-to-end', async t => {
  const r2 = await startMockR2(t);
  const localDir = await mkdtemp(join(tmpdir(), 'plugway-r2-local-'));
  const stageDir = await mkdtemp(join(tmpdir(), 'plugway-r2-stage-'));
  t.after(async () => {
    await rm(localDir, { recursive: true, force: true });
    await rm(stageDir, { recursive: true, force: true });
  });

  setR2Env(t, {
    SKILL_R2_ENDPOINT: r2.endpoint,
    SKILL_R2_BUCKET: BUCKET,
    SKILL_R2_ACCESS_KEY_ID: ACCESS_KEY,
    SKILL_R2_SECRET_ACCESS_KEY: SECRET_KEY,
    SKILL_R2_PREFIX: 'skills/',
    SKILL_ARTIFACT_DIR: localDir,
  });

  assert.equal(isSkillR2Enabled(), true);

  // Build a ~4.5 MiB skill ZIP with text + large incompressible .mp4 asset.
  const skillMd = Buffer.from('---\nname: r2-skill\ndescription: Stored in R2\n---\nInstructions.\n');
  const video = randomBytes(4 * 1024 * 1024 + 12345);
  const helper = Buffer.from('console.log("hello from R2");\n');
  const artifact = await saveBundle(new Map([
    ['SKILL.md', { data: skillMd, mode: 0o644 }],
    ['assets/demo.mp4', { data: video, mode: 0o644 }],
    ['scripts/run.js', { data: helper, mode: 0o755 }],
  ]), stageDir);
  assert.match(artifact.manifestSha256, /^[a-f0-9]{64}$/);
  const zipPath = join(stageDir, artifact.filename);
  const originalZip = await readFile(zipPath);

  // 1. Multipart upload using small part size (1 MiB) and verify abort on injected failure.
  r2.stats.failPartNumber = 2;
  await assert.rejects(uploadSkillObject(zipPath, artifact.filename, artifact.size, { partBytes: 1024 * 1024 }), /UploadPart 2 falhou/);
  assert.equal(r2.stats.multipartAborts, 1);
  assert.equal(r2.uploads.size, 0);
  r2.stats.failPartNumber = 0;

  await uploadSkillObject(zipPath, artifact.filename, artifact.size, { partBytes: 1024 * 1024 });
  const putsAfterUpload = r2.stats.puts;
  assert.ok(putsAfterUpload >= 5, 'expected multipart upload');
  assert.equal(r2.objects.get('skills/' + artifact.filename).data.length, artifact.size);

  // 2. Deduplication: second upload sees matching HEAD and skips all PUTs.
  await uploadSkillObject(zipPath, artifact.filename, artifact.size, { partBytes: 1024 * 1024 });
  assert.equal(r2.stats.puts, putsAfterUpload);

  // Remove the local copy completely: from here on, the artifact exists ONLY in R2.
  await rm(zipPath);

  // 3. Presigned URL downloads the exact ZIP directly from R2 with SigV4 verification.
  const presigned = presignSkillDownload(artifact.filename, {
    expiresSec: 300, downloadName: 'skill.zip', contentType: 'application/zip',
  });
  const dl = await fetch(presigned, { redirect: 'manual' });
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-disposition'), 'attachment; filename="skill.zip"');
  assert.equal(dl.headers.get('content-type'), 'application/zip');
  const downloadedZip = Buffer.from(await dl.arrayBuffer());
  assert.deepEqual(downloadedZip, originalZip);

  // 4. listSkillFiles + getSkillFile read ONLY small ranges from R2 (NOT the full 4+ MiB archive!).
  const bytesBeforeIndex = r2.stats.bytesSent;
  const fullGetsBeforeIndex = r2.stats.gets;
  const listed = await listSkillFiles(artifact);
  assert.equal(listed.total, 4);
  const readSkillMd = await getSkillFile(artifact, 'SKILL.md');
  assert.deepEqual(readSkillMd.bytes, skillMd);
  assert.equal(r2.stats.gets, fullGetsBeforeIndex, 'should never full-GET archive when manifestSha256 is present');
  const rangeBytesUsed = r2.stats.bytesSent - bytesBeforeIndex;
  assert.ok(rangeBytesUsed < 1024 * 1024, `expected < 1 MiB transferred via Range requests, got ${rangeBytesUsed}`);

  // 5. Large (> 512 KiB) file inside the ZIP streams cleanly via Range request and verifies SHA-256.
  const readVideo = await getSkillFile(artifact, 'assets/demo.mp4');
  assert.deepEqual(readVideo.bytes, video);

  // 6. Tampering detection: wrong manifestSha256 fails closed with UNAVAILABLE.
  await assert.rejects(
    listSkillFiles({ ...artifact, manifestSha256: '0'.repeat(64) }),
    e => e instanceof SkillFileError && e.code === 'UNAVAILABLE',
  );

  // 7. Legacy artifact (no manifestSha256) stored in R2 still verifies full archive SHA-256 and works.
  const legacyBundle = await saveBundle(new Map([['SKILL.md', { data: Buffer.from('legacy'), mode: 0o644 }]]), stageDir);
  await uploadSkillObject(join(stageDir, legacyBundle.filename), legacyBundle.filename, legacyBundle.size);
  await rm(join(stageDir, legacyBundle.filename));
  const legacyArtifact = { filename: legacyBundle.filename, sha256: legacyBundle.sha256, size: legacyBundle.size };
  assert.deepEqual((await getSkillFile(legacyArtifact, 'SKILL.md')).bytes, Buffer.from('legacy'));

  // 8. Legacy local-disk fallback when R2 is enabled but object is not in R2 (404).
  const localOnly = await saveBundle(new Map([['SKILL.md', { data: Buffer.from('local-only'), mode: 0o644 }]]), localDir);
  assert.equal(await headSkillObject(localOnly.filename), null);
  assert.deepEqual((await getSkillFile(localOnly, 'SKILL.md')).bytes, Buffer.from('local-only'));

  // 9. Full stream download via getSkillObjectStream works for API proxy fallback.
  const streamed = await getSkillObjectStream(artifact.filename);
  assert.equal(streamed.size, artifact.size);
  const chunks = [];
  for await (const c of streamed.stream) chunks.push(c);
  assert.deepEqual(Buffer.concat(chunks), originalZip);
});
