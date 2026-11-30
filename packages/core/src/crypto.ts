import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from './env';

let cachedKey: Buffer | undefined;
function key(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = env.encryptionKey.trim();
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('ENCRYPTION_KEY precisa ter 32 bytes (64 hex ou base64)');
  cachedKey = buf;
  return buf;
}

/** AES-256-GCM. Formato: v1.<iv>.<tag>.<ciphertext> (base64url). */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decrypt(payload: string): string {
  const [v, iv, tag, data] = payload.split('.');
  if (v !== 'v1' || !iv || !tag || data === undefined) throw new Error('payload cifrado inválido');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}


/** Stored-value envelope v1 with domain-separated contextual AAD. No legacy fallback. */
export function encryptBound(plain: string, context: string): string {
  if (!context) throw new Error('contexto criptográfico obrigatório');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptBound(payload: string, context: string): string {
  if (!context || payload.length > 16384 || !/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/.test(payload)) {
    throw new Error('envelope contextual inválido');
  }
  const [, iv, tag, data] = payload.split('.');
  const decode = (encoded: string) => {
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.toString('base64url') !== encoded) throw new Error('envelope contextual inválido');
    return bytes;
  };
  const nonce = decode(iv), authTag = decode(tag), encrypted = decode(data);
  if (nonce.length !== 12 || authTag.length !== 16 || encrypted.length === 0) throw new Error('envelope contextual inválido');
  const decipher = createDecipheriv('aes-256-gcm', key(), nonce);
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function encryptJson(value: unknown): string {
  return encrypt(JSON.stringify(value));
}

export function decryptJson<T>(payload: string | null | undefined, fallback: T): T {
  if (!payload) return fallback;
  return JSON.parse(decrypt(payload)) as T;
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Token de credencial: plw_<43 chars>. Guardado só como SHA-256 (RN-05). */
export function newAccessToken(kind: 'token' | 'oauth' | 'refresh' = 'token') {
  const prefix = kind === 'token' ? 'plw_' : kind === 'oauth' ? 'plw_oa_' : 'plw_rt_';
  const token = prefix + randomToken(32);
  return { token, hash: sha256(token), display: token.slice(0, prefix.length + 6) };
}
