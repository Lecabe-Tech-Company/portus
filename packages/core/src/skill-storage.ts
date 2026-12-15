import { createHash, createHmac } from 'node:crypto';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

export interface SkillR2Config {
  endpoint: URL;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  prefix: string;
}

const MiB = 1024 * 1024;
const SINGLE_PUT_MAX_BYTES = 32 * MiB;
const MULTIPART_PART_BYTES = 32 * MiB;
const R2_TIMEOUT_MS = 120_000;

function trimEnv(name: string): string {
  return (process.env[name] ?? '').trim();
}

/**
 * Returns Cloudflare R2 (S3-compatible) configuration when configured, or null to use local disk.
 * Throws if only a subset of required R2 variables is present so misconfiguration fails loudly.
 */
export function skillR2Config(): SkillR2Config | null {
  const endpointRaw = trimEnv('SKILL_R2_ENDPOINT');
  const bucket = trimEnv('SKILL_R2_BUCKET');
  const accessKeyId = trimEnv('SKILL_R2_ACCESS_KEY_ID');
  const secretAccessKey = trimEnv('SKILL_R2_SECRET_ACCESS_KEY');
  const configured = [endpointRaw, bucket, accessKeyId, secretAccessKey].filter(Boolean).length;
  if (configured === 0) return null;
  if (configured < 4) {
    throw new Error(
      'Configuração do Cloudflare R2 incompleta: informe SKILL_R2_ENDPOINT, SKILL_R2_BUCKET, SKILL_R2_ACCESS_KEY_ID e SKILL_R2_SECRET_ACCESS_KEY.',
    );
  }
  let endpoint: URL;
  try {
    endpoint = new URL(endpointRaw);
  } catch {
    throw new Error('SKILL_R2_ENDPOINT inválido.');
  }
  if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
    throw new Error('SKILL_R2_ENDPOINT deve usar https:// ou http://.');
  }
  if (endpoint.username || endpoint.password || !bucket || /[/?#\\]/.test(bucket)) {
    throw new Error('Configuração de endpoint ou bucket do R2 inválida.');
  }
  const region = trimEnv('SKILL_R2_REGION') || 'auto';
  const rawPrefix = trimEnv('SKILL_R2_PREFIX') || 'skills/';
  const prefix = rawPrefix.replace(/^\/+/, '').replace(/\/?$/, '/');
  return { endpoint, bucket, accessKeyId, secretAccessKey, region, prefix };
}

export function isSkillR2Enabled(): boolean {
  return skillR2Config() !== null;
}

export function skillObjectKey(config: SkillR2Config, filename: string): string {
  return config.prefix + filename.replace(/^\/+/, '');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function encodePath(path: string): string {
  return path.split('/').map(encodeRfc3986).join('/');
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function amzDates(now = new Date()) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function signingKey(secretAccessKey: string, dateStamp: string, region: string): Buffer {
  const kDate = hmac('AWS4' + secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
}

function canonicalQuery(params: [string, string][]): string {
  return params
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([ka, va], [kb, vb]) => (ka < kb ? -1 : ka > kb ? 1 : va < vb ? -1 : va > vb ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function objectUrl(config: SkillR2Config, key: string): URL {
  const basePath = config.endpoint.pathname.replace(/\/$/, '');
  const fullPath = `${basePath}/${encodeRfc3986(config.bucket)}/${encodePath(key)}`;
  return new URL(fullPath, config.endpoint.origin);
}

function signedRequest(
  config: SkillR2Config,
  method: string,
  key: string,
  options: {
    query?: [string, string][];
    headers?: Record<string, string>;
    payloadHash?: string;
    body?: Buffer | string;
    signal?: AbortSignal;
  } = {},
) {
  const url = objectUrl(config, key);
  const queryParams = options.query ?? [];
  const queryString = canonicalQuery(queryParams);
  if (queryString) url.search = '?' + queryString;

  const { amzDate, dateStamp } = amzDates();
  const payloadHash =
    options.payloadHash ?? (options.body !== undefined ? sha256Hex(options.body) : sha256Hex(''));

  const allHeaders: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    allHeaders[k.toLowerCase()] = v.trim();
  }
  const sortedNames = Object.keys(allHeaders).sort();
  const canonicalHeaders = sortedNames.map(k => `${k}:${allHeaders[k]}\n`).join('');
  const signedHeaders = sortedNames.join(';');
  const canonicalRequest = [
    method,
    url.pathname,
    queryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = createHmac('sha256', signingKey(config.secretAccessKey, dateStamp, config.region))
    .update(stringToSign)
    .digest('hex');

  const fetchHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(allHeaders)) {
    if (k !== 'host') fetchHeaders[k] = v;
  }
  fetchHeaders.authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const body: BodyInit | undefined =
    options.body === undefined
      ? undefined
      : typeof options.body === 'string'
        ? options.body
        : (options.body as unknown as BodyInit);

  return fetch(url.href, {
    method,
    headers: fetchHeaders,
    body,
    redirect: 'manual',
    signal: options.signal ?? AbortSignal.timeout(R2_TIMEOUT_MS),
  });
}

export async function headSkillObject(filename: string, signal?: AbortSignal): Promise<{ size: number; etag: string } | null> {
  const config = skillR2Config();
  if (!config) return null;
  const key = skillObjectKey(config, filename);
  const res = await signedRequest(config, 'HEAD', key, { signal });
  await res.body?.cancel();
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 HEAD falhou (${res.status})`);
  const size = Number(res.headers.get('content-length'));
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('R2 HEAD sem Content-Length válido');
  const etag = (res.headers.get('etag') ?? '').replace(/^"|"$/g, '');
  return { size, etag };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function readExact(handle: Awaited<ReturnType<typeof open>>, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const { bytesRead } = await handle.read(buf, total, length - total, position + total);
    if (!bytesRead) throw new Error('Arquivo local truncado durante upload para R2');
    total += bytesRead;
  }
  return buf;
}

export async function uploadSkillObject(
  localPath: string,
  filename: string,
  size: number,
  options: { partBytes?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const config = skillR2Config();
  if (!config) throw new Error('Cloudflare R2 não configurado.');
  const existing = await headSkillObject(filename, options.signal);
  if (existing && existing.size === size) return;

  const key = skillObjectKey(config, filename);
  const partBytes = options.partBytes ?? MULTIPART_PART_BYTES;
  const handle = await open(localPath, 'r');
  try {
    if (size <= Math.min(SINGLE_PUT_MAX_BYTES, partBytes)) {
      const body = await readExact(handle, 0, size);
      const res = await signedRequest(config, 'PUT', key, {
        headers: { 'content-type': 'application/zip' },
        body,
        signal: options.signal,
      });
      await res.body?.cancel();
      if (!res.ok) throw new Error(`R2 PUT falhou (${res.status})`);
      return;
    }

    const initRes = await signedRequest(config, 'POST', key, {
      query: [['uploads', '']],
      headers: { 'content-type': 'application/zip' },
      signal: options.signal,
    });
    const initXml = await initRes.text();
    if (!initRes.ok) throw new Error(`R2 CreateMultipartUpload falhou (${initRes.status})`);
    const uploadMatch = /<UploadId>([^<]+)<\/UploadId>/.exec(initXml);
    if (!uploadMatch) throw new Error('R2 CreateMultipartUpload sem UploadId');
    const uploadId = uploadMatch[1];

    const parts: { partNumber: number; etag: string }[] = [];
    try {
      let offset = 0;
      let partNumber = 1;
      while (offset < size) {
        const len = Math.min(partBytes, size - offset);
        const chunk = await readExact(handle, offset, len);
        const partRes = await signedRequest(config, 'PUT', key, {
          query: [['partNumber', String(partNumber)], ['uploadId', uploadId]],
          body: chunk,
          signal: options.signal,
        });
        await partRes.body?.cancel();
        if (!partRes.ok) throw new Error(`R2 UploadPart ${partNumber} falhou (${partRes.status})`);
        const etag = partRes.headers.get('etag');
        if (!etag) throw new Error(`R2 UploadPart ${partNumber} sem ETag`);
        parts.push({ partNumber, etag });
        offset += len;
        partNumber++;
      }

      const completeXml =
        '<CompleteMultipartUpload>' +
        parts.map(p => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`).join('') +
        '</CompleteMultipartUpload>';
      const completeRes = await signedRequest(config, 'POST', key, {
        query: [['uploadId', uploadId]],
        headers: { 'content-type': 'application/xml' },
        body: completeXml,
        signal: options.signal,
      });
      const completeBody = await completeRes.text();
      if (!completeRes.ok || /<Error>/.test(completeBody)) {
        throw new Error(`R2 CompleteMultipartUpload falhou (${completeRes.status})`);
      }
    } catch (err) {
      await signedRequest(config, 'DELETE', key, { query: [['uploadId', uploadId]] })
        .then(r => r.body?.cancel())
        .catch(() => {});
      throw err;
    }
  } finally {
    await handle.close();
  }
}

export async function getSkillObjectRange(
  filename: string,
  start: number,
  endInclusive: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  const config = skillR2Config();
  if (!config) throw new Error('Cloudflare R2 não configurado.');
  const expected = endInclusive - start + 1;
  if (expected <= 0) return Buffer.alloc(0);
  const key = skillObjectKey(config, filename);
  const res = await signedRequest(config, 'GET', key, {
    headers: { range: `bytes=${start}-${endInclusive}` },
    signal,
  });
  if (res.status !== 206 && !(res.status === 200 && start === 0)) {
    await res.body?.cancel();
    throw new Error(`R2 GET Range falhou (${res.status})`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length !== expected) {
    throw new Error(`R2 GET Range retornou ${bytes.length} bytes, esperado ${expected}`);
  }
  return bytes;
}

export async function getSkillObjectRangeStream(
  filename: string,
  start: number,
  endInclusive: number,
  signal?: AbortSignal,
): Promise<Readable> {
  const config = skillR2Config();
  if (!config) throw new Error('Cloudflare R2 não configurado.');
  const key = skillObjectKey(config, filename);
  const res = await signedRequest(config, 'GET', key, {
    headers: { range: `bytes=${start}-${endInclusive}` },
    signal,
  });
  if ((res.status !== 206 && !(res.status === 200 && start === 0)) || !res.body) {
    await res.body?.cancel();
    throw new Error(`R2 GET Range stream falhou (${res.status})`);
  }
  return Readable.fromWeb(res.body as WebReadableStream<Uint8Array>);
}

export async function getSkillObjectStream(
  filename: string,
  signal?: AbortSignal,
): Promise<{ stream: Readable; size: number } | null> {
  const config = skillR2Config();
  if (!config) return null;
  const key = skillObjectKey(config, filename);
  const res = await signedRequest(config, 'GET', key, { signal });
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new Error(`R2 GET falhou (${res.status})`);
  }
  const size = Number(res.headers.get('content-length'));
  if (!Number.isSafeInteger(size) || size < 0) {
    await res.body.cancel();
    throw new Error('R2 GET sem Content-Length válido');
  }
  return { stream: Readable.fromWeb(res.body as WebReadableStream<Uint8Array>), size };
}

export function presignSkillDownload(
  filename: string,
  options: { expiresSec?: number; downloadName?: string; contentType?: string; now?: Date } = {},
): string {
  const config = skillR2Config();
  if (!config) throw new Error('Cloudflare R2 não configurado.');
  const key = skillObjectKey(config, filename);
  const url = objectUrl(config, key);
  const { amzDate, dateStamp } = amzDates(options.now);
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const expiresSec = Math.max(1, Math.min(options.expiresSec ?? 300, 604800));

  const params: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${config.accessKeyId}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSec)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  if (options.downloadName) {
    params.push(['response-content-disposition', `attachment; filename="${options.downloadName.replace(/["\\\r\n]/g, '')}"`]);
  }
  if (options.contentType) {
    params.push(['response-content-type', options.contentType]);
  }

  const queryString = canonicalQuery(params);
  const canonicalRequest = [
    'GET',
    url.pathname,
    queryString,
    `host:${url.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = createHmac('sha256', signingKey(config.secretAccessKey, dateStamp, config.region))
    .update(stringToSign)
    .digest('hex');

  url.search = `?${queryString}&X-Amz-Signature=${signature}`;
  return url.href;
}
