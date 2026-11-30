import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { ToolListChangedNotificationSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { prisma, type Installation, type Template } from './db';
import { decrypt, decryptJson } from './crypto';
import { env } from './env';
import { assertPublicUrl } from './net';
import { buildHeaders, buildStdioSpec, type InstallationConfig, type StdioSpec } from './templates';
import { InstallationOAuthProvider } from './upstream-oauth';
import { builtinToolsFor, callBuiltinTool } from './rest';

export const CALL_TIMEOUT_MS = 60_000;
const IDLE_MS = 10 * 60_000;
const CLIENT_INFO = { name: 'plugway', version: '0.1.0' };

export type CachedTool = Pick<Tool, 'name' | 'description' | 'inputSchema' | 'annotations'> & {
  /** Tool final de um gateway aninhado: executa via call_mcp_tool do upstream. */
  via?: 'gateway';
  /** Instruções de uso vindas do gateway (limites, exemplos). */
  instructions?: string;
};
export type LoadedInstallation = Installation & { template: Template | null };

export class NeedsAuthError extends Error {
  constructor(message = 'Autorização OAuth do MCP de destino necessária') {
    super(message);
  }
}

export async function loadInstallation(id: string): Promise<LoadedInstallation> {
  return prisma.installation.findUniqueOrThrow({ where: { id }, include: { template: true } });
}

export function installationConfig(inst: Installation): InstallationConfig {
  return decryptJson<InstallationConfig>(inst.config, { values: {} });
}

export function stdioSpecFor(inst: LoadedInstallation): StdioSpec {
  if (!inst.template) throw new Error('instalação stdio sem template');
  return buildStdioSpec(inst.template, installationConfig(inst));
}

// ------------------------------------------------------------------ runner (stdio)

async function runnerRpc<T>(inst: LoadedInstallation, method: 'tools/list' | 'tools/call', params: unknown): Promise<T> {
  if (inst.sandboxUid == null) throw new Error('instalação stdio sem sandboxUid');
  const res = await fetch(`${env.runnerUrl}/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.runnerSecret}` },
    body: JSON.stringify({ installationId: inst.id, uid: inst.sandboxUid, spec: stdioSpecFor(inst), method, params }),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS + 30_000),
  });
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok || body.error) throw new Error(body.error ?? `runner HTTP ${res.status}`);
  return body.result as T;
}

export async function stopStdio(installationId: string) {
  await fetch(`${env.runnerUrl}/stop`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.runnerSecret}` },
    body: JSON.stringify({ installationId }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

// ------------------------------------------------------------------ remotos (HTTP/SSE)

/**
 * Ordem do client OAuth: client próprio da instalação > client estático do template (admin) > DCR.
 */
export function oauthProviderFor(inst: LoadedInstallation) {
  const t = inst.template;
  const cfg = installationConfig(inst);
  const client = cfg.oauthClient?.clientId
    ? { clientId: cfg.oauthClient.clientId, clientSecret: cfg.oauthClient.clientSecret || null }
    : t?.oauthClientId
      ? { clientId: t.oauthClientId, clientSecret: t.oauthClientSecret ? decrypt(t.oauthClientSecret) : null }
      : null;
  return new InstallationOAuthProvider(inst.id, inst.userId, client, cfg.oauthScopes || t?.oauthScopes || undefined);
}

async function connectRemote(inst: LoadedInstallation, onToolsChanged?: () => void): Promise<Client> {
  if (!inst.url) throw new Error('instalação remota sem URL');
  const url = await assertPublicUrl(inst.url);
  const headers = buildHeaders(inst.template?.configSchema, installationConfig(inst));
  const authProvider = inst.upstreamAuth === 'oauth' ? oauthProviderFor(inst) : undefined;
  const requestInit = { headers };
  const transport =
    inst.transport === 'sse'
      ? new SSEClientTransport(url, { requestInit, authProvider, eventSourceInit: { fetch: (u, i) => fetch(u, { ...i, headers: { ...(i?.headers as Record<string, string>), ...headers } }) } })
      : new StreamableHTTPClientTransport(url, { requestInit, authProvider });
  const client = new Client(CLIENT_INFO);
  try {
    await client.connect(transport);
  } catch (err) {
    if (err instanceof UnauthorizedError) throw new NeedsAuthError();
    throw err;
  }
  if (onToolsChanged) client.setNotificationHandler(ToolListChangedNotificationSchema, async () => onToolsChanged());
  return client;
}

/** Conexões remotas reaproveitadas, fechadas após 10 min ociosas. */
class RemotePool {
  private entries = new Map<string, { client: Client; key: string; timer: NodeJS.Timeout }>();
  onToolsChanged?: (installationId: string) => void;

  private keyOf(inst: LoadedInstallation) {
    return `${inst.updatedAt.getTime()}`;
  }

  async get(inst: LoadedInstallation): Promise<Client> {
    const key = this.keyOf(inst);
    const hit = this.entries.get(inst.id);
    if (hit && hit.key === key) {
      hit.timer.refresh();
      return hit.client;
    }
    if (hit) await this.drop(inst.id);
    const client = await connectRemote(inst, () => this.onToolsChanged?.(inst.id));
    const timer = setTimeout(() => void this.drop(inst.id), IDLE_MS);
    timer.unref();
    client.onclose = () => {
      if (this.entries.get(inst.id)?.client === client) this.entries.delete(inst.id);
    };
    this.entries.set(inst.id, { client, key, timer });
    return client;
  }

  async drop(id: string) {
    const e = this.entries.get(id);
    if (!e) return;
    this.entries.delete(id);
    clearTimeout(e.timer);
    await e.client.close().catch(() => undefined);
  }
}

export const remotePool = new RemotePool();

// ------------------------------------------------------------------ API comum

export async function listUpstreamTools(inst: LoadedInstallation): Promise<CachedTool[]> {
  if (inst.transport === 'builtin') {
    return builtinToolsFor(inst);
  }
  if (inst.transport === 'stdio') {
    const r = await runnerRpc<{ tools: Tool[] }>(inst, 'tools/list', {});
    return r.tools.map(slimTool);
  }
  const client = await remotePool.get(inst);
  const tools: CachedTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : {});
    tools.push(...page.tools.map(slimTool));
    cursor = page.nextCursor;
  } while (cursor && tools.length < 2000);
  return tools;
}

export async function callUpstreamTool(
  inst: LoadedInstallation,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  grantAllowedEndpoints?: string[] | null,
): Promise<CallToolResult> {
  if (inst.transport === 'builtin') {
    return callBuiltinTool(inst, name, args, signal, grantAllowedEndpoints);
  }
  if (inst.transport === 'stdio') {
    return runnerRpc<CallToolResult>(inst, 'tools/call', { name, arguments: args });
  }
  try {
    const client = await remotePool.get(inst);
    return (await client.callTool({ name, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS })) as CallToolResult;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw new NeedsAuthError();
    throw err;
  }
}

function slimTool(t: Tool): CachedTool {
  return { name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations };
}

/*
 * Adaptador de gateway aninhado (ex.: Renew IT): MCPs que expõem exatamente o contrato
 * list_mcp_tools / show_mcp_tool_instructions / call_mcp_tool ganham as tools finais no
 * catálogo do Plugway, com schema e marcação de escrita vindos do próprio gateway.
 * Um nível só: as tools finais não são expandidas de novo, então não há ciclo.
 * Não amplia acesso: a execução passa pelo call_mcp_tool do upstream com a mesma credencial,
 * e o upstream continua autorizando. Se o contrato não responder como esperado, mantém as
 * três tools originais.
 */
const GATEWAY_TOOLS = ['list_mcp_tools', 'show_mcp_tool_instructions', 'call_mcp_tool'];
const GATEWAY_MAX_TOOLS = 200;

function resultJson<T>(r: CallToolResult): T | null {
  if (r.isError) return null;
  const text = r.content?.find((c) => c.type === 'text');
  if (!text || text.type !== 'text') return null;
  try {
    return JSON.parse(text.text) as T;
  } catch {
    return null;
  }
}

export function isGateway(tools: CachedTool[]) {
  const names = new Set(tools.map((t) => t.name));
  return GATEWAY_TOOLS.every((n) => names.has(n));
}

type ToolCaller = (inst: LoadedInstallation, name: string, args: Record<string, unknown>) => Promise<CallToolResult>;

export async function expandGateway(inst: LoadedInstallation, tools: CachedTool[], call: ToolCaller = callUpstreamTool): Promise<CachedTool[]> {
  if (!isGateway(tools)) return tools;
  try {
    const list = resultJson<{ tools?: { name?: string; description?: string }[] }>(await call(inst, 'list_mcp_tools', {}));
    const inner = (list?.tools ?? []).filter((t): t is { name: string; description?: string } => typeof t.name === 'string' && !GATEWAY_TOOLS.includes(t.name));
    if (!inner.length) return tools;
    const out: CachedTool[] = [];
    const queue = inner.slice(0, GATEWAY_MAX_TOOLS);
    // 4 em paralelo: não martela o gateway no refresh.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let t = queue.shift(); t; t = queue.shift()) {
          const info = resultJson<{ description?: string; instructions?: string; changes_data?: boolean; arguments?: Tool['inputSchema'] }>(
            await call(inst, 'show_mcp_tool_instructions', { tool: t.name }).catch(() => ({ content: [], isError: true }) as CallToolResult),
          );
          out.push({
            name: t.name,
            description: info?.description ?? t.description,
            inputSchema: info?.arguments?.type === 'object' ? info.arguments : { type: 'object' },
            // Sem informação do gateway, não afirma que é só leitura.
            annotations: info?.changes_data === false ? { readOnlyHint: true } : { readOnlyHint: false },
            ...(info?.instructions ? { instructions: info.instructions.slice(0, 4000) } : {}),
            via: 'gateway',
          });
        }
      }),
    );
    return out.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return tools;
  }
}

/** Atualiza o cache de tools e o status da instalação (CU-09). */
export async function refreshToolCache(installationId: string) {
  const inst = await loadInstallation(installationId);
  if (inst.status === 'disabled') return inst;
  try {
    const tools = await expandGateway(inst, await listUpstreamTools(inst));
    await prisma.toolCache.upsert({
      where: { installationId },
      create: { installationId, tools: tools as object[] },
      update: { tools: tools as object[], refreshedAt: new Date() },
    });
    return prisma.installation.update({ where: { id: installationId }, data: { status: 'ok', lastError: null } });
  } catch (err) {
    const needsAuth = err instanceof NeedsAuthError || err instanceof UnauthorizedError;
    return prisma.installation.update({
      where: { id: installationId },
      data: {
        status: needsAuth ? 'needs_auth' : 'error',
        lastError: (err instanceof Error ? err.message : String(err)).slice(0, 1000),
      },
    });
  }
}

remotePool.onToolsChanged = (id) => void refreshToolCache(id);
