/** Arquivo que veio na resposta de uma API e que o agente recebe por link, fora da conversa. */
export interface ResponseFile {
  bytes: Buffer;
  contentType: string;
}

/** O que entra no corpo no lugar do conteúdo do arquivo. */
export interface ResponseFileLink {
  fileUrl: string;
  contentType: string;
  bytes: number;
  expiresAt: string;
  note: string;
}

/** Guarda o arquivo por um tempo. Quem implementa cuida de prazo, espaço e sigilo do link. */
export interface ResponseFileStore {
  save(file: ResponseFile): Promise<ResponseFileLink>;
}

/** Teto da resposta que traz arquivo: cerca de 6 minutos de WAV a 24 kHz em Base64. */
export const MAX_FILE_RESPONSE_BYTES = 25 * 1024 * 1024;
/** Base64 a partir deste tamanho vira link. Menor que isso cabe na conversa. */
export const MIN_BASE64_FILE_CHARS = 16 * 1024;
export const UNKNOWN_FILE_TYPE = 'application/octet-stream';

const MAX_DEPTH = 32;
const DATA_URI_RE = /^data:([^;,]{1,100})[^,]{0,200};base64,/;
const FILE_TYPE_RE = /^(?:(?:audio|image|video|font)\/(?!svg)|application\/(?:octet-stream|pdf|zip|gzip)$)/;
const TYPE_KEYS = ['mime_type', 'mimeType', 'content_type', 'contentType', 'media_type', 'mediaType'];

type Container = Record<string, unknown> | unknown[];

interface EmbeddedFile {
  file: ResponseFile;
  replaceWith: (link: ResponseFileLink) => void;
}

/** Só o tipo, sem parâmetros, quando tem o formato de um tipo de mídia. */
export function mediaType(value: unknown): string {
  const type = typeof value === 'string' ? value.split(';')[0].trim().toLowerCase() : '';
  return /^[a-z]+\/[a-z0-9.+-]{1,80}$/.test(type) ? type : UNKNOWN_FILE_TYPE;
}

export const isFileType = (contentType: string | null) => contentType !== null && FILE_TYPE_RE.test(mediaType(contentType));

function decodeFile(text: string, owner: Container): ResponseFile | null {
  if (text.length < MIN_BASE64_FILE_CHARS) return null;
  const uri = DATA_URI_RE.exec(text.slice(0, 400));
  const encoded = uri ? text.slice(uri[0].length) : text;
  // Procura o que não é Base64 em vez de casar o texto todo: tempo linear e sem retrocesso em textos longos.
  if (/[^A-Za-z0-9+/_=\r\n-]/.test(encoded)) return null;
  const declared = uri?.[1] ?? (Array.isArray(owner) ? undefined : TYPE_KEYS.map((key) => owner[key]).find((value) => typeof value === 'string'));
  return { bytes: Buffer.from(encoded, 'base64'), contentType: mediaType(declared) };
}

/** Acha os arquivos em Base64 dentro de um JSON. Custo linear no tamanho do corpo. */
export function findEmbeddedFiles(body: unknown): EmbeddedFile[] {
  const found: EmbeddedFile[] = [];
  const visit = (owner: Container, depth: number) => {
    for (const [key, value] of Object.entries(owner)) {
      if (typeof value === 'string') {
        const file = decodeFile(value, owner);
        if (file) found.push({ file, replaceWith: (link) => { (owner as Record<string, unknown>)[key] = link; } });
      } else if (value !== null && typeof value === 'object' && depth < MAX_DEPTH) {
        visit(value as Container, depth + 1);
      }
    }
  };
  if (body !== null && typeof body === 'object') visit(body as Container, 0);
  return found;
}

/** Limita quantas respostas grandes ficam na memória ao mesmo tempo. As demais esperam, dentro do próprio prazo. */
export class LargeResponseGate {
  private readonly waiting: (() => void)[] = [];

  constructor(private free: number) {}

  async enter(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.free > 0) this.free--;
    else await this.turn(signal);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      const next = this.waiting.shift();
      if (next) next();
      else this.free++;
    };
  }

  private turn(signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      const go = () => { signal.removeEventListener('abort', giveUp); resolve(); };
      const giveUp = () => { this.waiting.splice(this.waiting.indexOf(go), 1); reject(signal.reason); };
      this.waiting.push(go);
      signal.addEventListener('abort', giveUp, { once: true });
    });
  }
}
