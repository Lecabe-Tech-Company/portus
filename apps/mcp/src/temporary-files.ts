import { createHash, randomBytes } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RequestHandler } from 'express';
import type { ResponseFile, ResponseFileLink, ResponseFileStore } from '@plugway/core';

const TTL_MS = 60 * 60 * 1000;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;
const SWEEP_MS = 60 * 1000;

const EXTENSIONS: Record<string, string> = {
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/aac': 'aac',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'application/pdf': 'pdf', 'application/zip': 'zip',
};

interface Entry {
  name: string;
  contentType: string;
  bytes: number;
  expiresAt: number;
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Arquivos das respostas de API, no disco do próprio hub, por uma hora.
 * O link leva um código sorteado de 256 bits, e o disco só guarda o hash dele. O índice fica na memória:
 * reiniciar o hub apaga tudo. Com mais de uma cópia do hub, isto precisa virar armazenamento comum.
 */
export class TemporaryFiles implements ResponseFileStore {
  /** Em ordem de chegada, então o primeiro é sempre o mais antigo. */
  private readonly entries = new Map<string, Entry>();
  private total = 0;
  private readonly ready: Promise<unknown>;

  constructor(
    private readonly directory: string,
    private readonly baseUrl: string,
    private readonly limits = { ttlMs: TTL_MS, maxTotalBytes: MAX_TOTAL_BYTES },
  ) {
    this.ready = rm(directory, { recursive: true, force: true }).then(() => mkdir(directory, { recursive: true, mode: 0o700 }));
    this.ready.catch((error: Error) => console.error(`temporary files: ${error.message}`));
    setInterval(() => void this.makeRoom(0), SWEEP_MS).unref();
  }

  async save({ bytes, contentType }: ResponseFile): Promise<ResponseFileLink> {
    await this.ready;
    await this.makeRoom(bytes.length);
    const token = randomBytes(32).toString('base64url');
    const name = digest(token);
    const expiresAt = Date.now() + this.limits.ttlMs;
    await writeFile(join(this.directory, name), bytes, { mode: 0o600 });
    this.entries.set(name, { name, contentType, bytes: bytes.length, expiresAt });
    this.total += bytes.length;
    return {
      fileUrl: `${this.baseUrl}/${token}`,
      contentType,
      bytes: bytes.length,
      expiresAt: new Date(expiresAt).toISOString(),
      note: 'O Plugway trocou o Base64 por este link. Baixe com GET, sem credencial, até expiresAt. O arquivo já vem decodificado.',
    };
  }

  /** GET /:token */
  readonly serve: RequestHandler<{ token: string }> = (req, res) => {
    const entry = this.entries.get(digest(req.params.token));
    if (!entry || entry.expiresAt <= Date.now()) {
      res.status(404).json({ error: 'Arquivo não encontrado ou vencido. Faça a chamada de novo.' });
      return;
    }
    res.set({
      'Content-Type': entry.contentType,
      'Content-Disposition': `attachment; filename="arquivo.${EXTENSIONS[entry.contentType] ?? 'bin'}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    });
    res.sendFile(entry.name, { root: this.directory, cacheControl: false }, (error) => {
      if (error && !res.headersSent) res.status(404).end();
    });
  };

  /** Apaga os vencidos e, se ainda faltar espaço, os mais antigos. */
  private async makeRoom(incoming: number) {
    const now = Date.now();
    for (const entry of this.entries.values()) {
      if (entry.expiresAt > now && this.total + incoming <= this.limits.maxTotalBytes) break;
      this.entries.delete(entry.name);
      this.total -= entry.bytes;
      await rm(join(this.directory, entry.name), { force: true });
    }
  }
}
