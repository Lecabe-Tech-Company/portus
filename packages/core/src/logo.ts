import { z } from 'zod';

/** Formatos de imagem permitidos para logos de conectores. */
export const ALLOWED_LOGO_MIMES = [
  'image/jpeg',
  'image/png',
  'image/svg+xml',
  'image/webp',
  'image/avif',
] as const;

export type AllowedLogoMime = (typeof ALLOWED_LOGO_MIMES)[number];

/** Limite máximo do arquivo de imagem decodificado (512 KiB). */
export const MAX_LOGO_BYTES = 512 * 1024;

/** Limite aproximado da string data URI (base64 + cabeçalho). */
export const MAX_LOGO_DATA_URL_CHARS = Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 128;

const DATA_URL_RE = /^data:(image\/(?:jpe?g|png|svg\+xml|webp|avif));base64,([A-Za-z0-9+/=\s]+)$/i;

const MIME_ALIASES: Record<string, AllowedLogoMime> = {
  'image/jpg': 'image/jpeg',
  'image/jpeg': 'image/jpeg',
  'image/png': 'image/png',
  'image/svg+xml': 'image/svg+xml',
  'image/webp': 'image/webp',
  'image/avif': 'image/avif',
};

const DANGEROUS_SVG_PATTERNS: RegExp[] = [
  /<!ENTITY\b/i,
  /<\s*script\b/i,
  /<\s*foreignObject\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*applet\b/i,
  /<\s*meta\b/i,
  /<\s*base\b/i,
  /<\s*link\b/i,
  /\bon[a-z]+\s*=/i,
  /(?:javascript|vbscript)\s*:/i,
  /data\s*:\s*(?:text\/html|application\/)/i,
  /(?:xlink:href|href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i,
  /url\(\s*["']?\s*(?:https?:|\/\/)/i,
  /@import\b/i,
];

function isPng(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isJpeg(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isWebp(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function isAvif(buf: Buffer): boolean {
  if (buf.length < 16) return false;
  if (buf.subarray(4, 8).toString('ascii') !== 'ftyp') return false;
  const boxSize = Math.min(buf.readUInt32BE(0) || buf.length, buf.length, 128);
  const majorBrand = buf.subarray(8, 12).toString('ascii');
  if (majorBrand === 'avif' || majorBrand === 'avis') return true;
  // Brands compatíveis começam no byte 16 em blocos de 4 bytes.
  for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
    const brand = buf.subarray(offset, offset + 4).toString('ascii');
    if (brand === 'avif' || brand === 'avis') return true;
  }
  return false;
}

function validateSvgBuffer(buf: Buffer): void {
  if (buf.includes(0x00)) {
    throw new Error('Arquivo SVG inválido.');
  }
  const text = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!/<svg\b/i.test(text) || !/<\/svg\s*>/i.test(text)) {
    throw new Error('Arquivo SVG inválido: elemento <svg> ausente.');
  }
  for (const re of DANGEROUS_SVG_PATTERNS) {
    if (re.test(text)) {
      throw new Error('Arquivo SVG contém elementos ou referências externas não permitidas por segurança.');
    }
  }
}

/**
 * Valida e normaliza um logo em formato data URI base64 (JPG, PNG, SVG, WebP ou AVIF).
 * Verifica assinatura binária (magic bytes) para formatos raster e regras de segurança para SVG.
 */
export function validateConnectorLogoDataUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length > MAX_LOGO_DATA_URL_CHARS) {
    throw new Error('Logo muito grande. Envie uma imagem de até 512 KB.');
  }
  const match = DATA_URL_RE.exec(trimmed);
  if (!match) {
    throw new Error('Formato de imagem inválido. Use JPG, PNG, SVG, WebP ou AVIF.');
  }
  const mime = MIME_ALIASES[match[1].toLowerCase()];
  if (!mime) {
    throw new Error('Formato de imagem não suportado. Use JPG, PNG, SVG, WebP ou AVIF.');
  }

  const cleanBase64 = match[2].replace(/\s+/g, '');
  if (!cleanBase64 || cleanBase64.length % 4 === 1) {
    throw new Error('Imagem corrompida (base64 inválido).');
  }
  const buf = Buffer.from(cleanBase64, 'base64');
  if (buf.length === 0) {
    throw new Error('Arquivo de imagem vazio.');
  }
  if (buf.length > MAX_LOGO_BYTES) {
    throw new Error('Logo muito grande. Envie uma imagem de até 512 KB.');
  }

  if (mime === 'image/png' && !isPng(buf)) {
    throw new Error('Conteúdo do arquivo não corresponde a um PNG válido.');
  }
  if (mime === 'image/jpeg' && !isJpeg(buf)) {
    throw new Error('Conteúdo do arquivo não corresponde a um JPG/JPEG válido.');
  }
  if (mime === 'image/webp' && !isWebp(buf)) {
    throw new Error('Conteúdo do arquivo não corresponde a um WebP válido.');
  }
  if (mime === 'image/avif' && !isAvif(buf)) {
    throw new Error('Conteúdo do arquivo não corresponde a um AVIF válido.');
  }
  if (mime === 'image/svg+xml') {
    validateSvgBuffer(buf);
  }

  return `data:${mime};base64,${buf.toString('base64')}`;
}

/** Schema Zod para campo `logoUrl` opcional/anulável em conectores e templates. */
export const connectorLogoSchema = z
  .string()
  .max(MAX_LOGO_DATA_URL_CHARS, 'Logo muito grande. Envie uma imagem de até 512 KB.')
  .transform((value, ctx) => {
    try {
      return validateConnectorLogoDataUrl(value);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : 'Imagem inválida.',
      });
      return z.NEVER;
    }
  });
