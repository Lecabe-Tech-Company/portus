import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { NSJAIL_BIN, jailArgs } from './jail';

export interface StdioSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
}

const IDLE_MS = Number(process.env.RUNNER_IDLE_MS ?? 10 * 60_000);
/** npx/uvx podem baixar o pacote na primeira vez. */
const CONNECT_TIMEOUT_MS = Number(process.env.RUNNER_CONNECT_TIMEOUT_MS ?? 180_000);
export const CALL_TIMEOUT_MS = 60_000;

interface Entry {
  client: Client;
  /** Hash do spec: mudou a config, o processo é recriado. */
  fingerprint: string;
  timer: NodeJS.Timeout;
  stderr: string[];
}

/** Um processo MCP persistente por instalação, dentro do nsjail (SPEC §9.1). */
export class StdioPool {
  private entries = new Map<string, Entry>();
  private connecting = new Map<string, Promise<Entry>>();

  get size() {
    return this.entries.size;
  }

  private fingerprint(uid: number, spec: StdioSpec) {
    return createHash('sha256').update(JSON.stringify([uid, spec])).digest('hex');
  }

  private touch(id: string, e: Entry) {
    clearTimeout(e.timer);
    e.timer = setTimeout(() => void this.stop(id), IDLE_MS);
    e.timer.unref();
  }

  async get(id: string, uid: number, spec: StdioSpec): Promise<Client> {
    const fp = this.fingerprint(uid, spec);
    const current = this.entries.get(id);
    if (current && current.fingerprint === fp) {
      this.touch(id, current);
      return current.client;
    }
    if (current) await this.stop(id);
    let pending = this.connecting.get(id);
    if (!pending) {
      pending = this.connect(id, uid, spec, fp).finally(() => this.connecting.delete(id));
      this.connecting.set(id, pending);
    }
    return (await pending).client;
  }

  private async connect(id: string, uid: number, spec: StdioSpec, fingerprint: string): Promise<Entry> {
    const args = jailArgs({ installId: id, uid, command: spec.command, args: spec.args, env: spec.env, timeLimitSec: 0 });
    const transport = new StdioClientTransport({ command: NSJAIL_BIN, args, stderr: 'pipe' });
    const stderr: string[] = [];
    transport.stderr?.on('data', (d: Buffer) => {
      stderr.push(d.toString());
      if (stderr.length > 50) stderr.shift();
    });
    const client = new Client({ name: 'plugway-runner', version: '0.1.0' });
    const entry: Entry = { client, fingerprint, stderr, timer: setTimeout(() => undefined, 0) };
    client.onclose = () => {
      if (this.entries.get(id) === entry) {
        clearTimeout(entry.timer);
        this.entries.delete(id);
      }
    };
    try {
      await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS });
    } catch (err) {
      await transport.close().catch(() => undefined);
      const tail = stderr.join('').slice(-800).trim();
      throw new Error(`falha ao iniciar o MCP: ${err instanceof Error ? err.message : err}${tail ? `\n${tail}` : ''}`);
    }
    this.entries.set(id, entry);
    this.touch(id, entry);
    return entry;
  }

  async stop(id: string) {
    const e = this.entries.get(id);
    if (!e) return;
    this.entries.delete(id);
    clearTimeout(e.timer);
    await e.client.close().catch(() => undefined);
  }

  async stopAll() {
    await Promise.all([...this.entries.keys()].map((id) => this.stop(id)));
  }
}
