import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { discoverOAuthServerInfo, refreshAuthorization, UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { InvalidClientError, InvalidGrantError, UnauthorizedClientError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { ToolListChangedNotificationSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { RunnerSandboxUnavailableError, RUNNER_SANDBOX_UNAVAILABLE } from '@plugway/shared';
import { Prisma, prisma, type Installation, type Template } from './db';
import { decrypt, decryptJson, encryptJson } from './crypto';
import { env } from './env';
import { assertPublicUrl } from './net';
import { buildHeaders, buildStdioSpec, type InstallationConfig, type StdioSpec } from './templates';
import { discoverOAuthPin, InstallationOAuthProvider, type OAuthPin } from './upstream-oauth';
import { NeedsAuthError, OAuthPinError, logUpstreamError, publicUpstreamErrorText, upstreamErrorCode, upstreamHttpStatus, type UpstreamErrorCode } from './upstream-errors';
import { upstreamFetch } from './upstream-fetch';
import { officialConnector, officialCredentials, officialUsesAutomaticOAuth, sanitizeAuthorizationParams } from './official-connectors';

export { NeedsAuthError } from './upstream-errors';
import { builtinToolsFor, callBuiltinTool } from './rest';
import type { ResponseFileStore } from './response-files';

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
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string; code?: string };
  if (res.status === 503 && body.code === RUNNER_SANDBOX_UNAVAILABLE.code) throw new RunnerSandboxUnavailableError();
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
  const scope = cfg.oauthScopes || t?.oauthScopes || undefined;
  if (cfg.oauthClient?.clientId) {
    const client = { clientId: cfg.oauthClient.clientId, clientSecret: cfg.oauthClient.clientSecret || null };
    // Pin do app do próprio usuário: guardado no config cifrado da instalação.
    return new InstallationOAuthProvider(inst.id, inst.userId, client, scope, cfg.oauthClient.pin ?? null, async (pin) => {
      const current = installationConfig(await loadInstallation(inst.id));
      if (current.oauthClient?.clientId !== cfg.oauthClient!.clientId) return;
      await prisma.installation.update({
        where: { id: inst.id },
        data: { config: encryptJson({ ...current, oauthClient: { ...current.oauthClient, pin } }) },
      });
    });
  }
  const authorizationParams = sanitizeAuthorizationParams(t?.authorizationParams);
  if (t?.official) {
    // Conector oficial (RN-OC-041): client das variáveis de ambiente, pin do código, sem aprender pin.
    const def = officialConnector(t.slug);
    const creds = def ? officialCredentials(def.provider) : null;
    if (!creds && !officialUsesAutomaticOAuth(t.slug)) throw new NeedsAuthError('OFFICIAL_APP_UNAVAILABLE: app oficial não configurado neste ambiente');
    const pin: OAuthPin | null = t.oauthTokenEndpoint
      ? { issuer: t.oauthIssuer, authorizationEndpoint: t.oauthAuthorizationEndpoint, tokenEndpoint: t.oauthTokenEndpoint }
      : null;
    return new InstallationOAuthProvider(inst.id, inst.userId, creds, scope, pin).configure({ authorizationParams, pinRequired: true });
  }
  if (t?.oauthClientId) {
    const client = { clientId: t.oauthClientId, clientSecret: t.oauthClientSecret ? decrypt(t.oauthClientSecret) : null };
    const pin: OAuthPin | null = t.oauthTokenEndpoint
      ? { issuer: t.oauthIssuer, authorizationEndpoint: t.oauthAuthorizationEndpoint, tokenEndpoint: t.oauthTokenEndpoint }
      : null;
    // Pin do app do template: só grava se ainda não houver (o admin redefine ao trocar o client).
    return new InstallationOAuthProvider(inst.id, inst.userId, client, scope, pin, async (p) => {
      await prisma.template.updateMany({
        where: { id: t.id, oauthClientId: t.oauthClientId, oauthTokenEndpoint: null },
        data: { oauthIssuer: p.issuer, oauthAuthorizationEndpoint: p.authorizationEndpoint, oauthTokenEndpoint: p.tokenEndpoint },
      });
    }).configure({ authorizationParams });
  }
  return new InstallationOAuthProvider(inst.id, inst.userId, null, scope).configure({ authorizationParams });
}

/** fetch fixado por IP para o OAuth de uma instalação (descoberta, registro e token). */
export function oauthFetchFor(inst: LoadedInstallation) {
  return upstreamFetch({ origin: inst.url ? new URL(inst.url).origin : undefined });
}

/**
 * Antes de mandar o usuário ao provedor com client estático: garante o pin (RN-OC-001).
 * Sem pin gravado, descobre agora pelo transporte fixado e grava.
 */
export async function ensureOAuthPin(inst: LoadedInstallation, provider: InstallationOAuthProvider) {
  if (provider.oauthPin || !inst.url) return;
  // Oficial: o pin vem do issuer do código (sincronização), nunca da descoberta pelo MCP.
  if (provider.requiresFixedPin) throw new OAuthPinError('Servidor de autorização do conector oficial não fixado');
  if (!provider.usesStaticClient) return;
  await provider.setPin(await discoverOAuthPin(inst.url));
}

/** Templates com app OAuth e sem pin (legado): fixa pelo transporte fixado. Chamado na inicialização da API. */
export async function backfillTemplateOAuthPins(log: (msg: string) => void = console.warn) {
  const rows = await prisma.template.findMany({
    where: { oauthClientId: { not: null }, oauthTokenEndpoint: null, url: { not: null } },
    select: { id: true, slug: true, url: true, oauthClientId: true },
  });
  for (const t of rows) {
    try {
      const pin = await discoverOAuthPin(t.url!);
      await prisma.template.updateMany({
        where: { id: t.id, oauthClientId: t.oauthClientId, oauthTokenEndpoint: null },
        data: { oauthIssuer: pin.issuer, oauthAuthorizationEndpoint: pin.authorizationEndpoint, oauthTokenEndpoint: pin.tokenEndpoint },
      });
      log(`[oauth] pin fixado para o template ${t.slug}: ${pin.issuer ?? pin.tokenEndpoint}`);
    } catch (err) {
      logUpstreamError(`pin do template ${t.slug}`, err);
    }
  }
}

async function connectRemote(inst: LoadedInstallation, onToolsChanged?: () => void): Promise<Client> {
  if (!inst.url) throw new Error('instalação remota sem URL');
  const url = await assertPublicUrl(inst.url);
  const headers = buildHeaders(inst.template?.configSchema, installationConfig(inst));
  const authProvider = inst.upstreamAuth === 'oauth' ? oauthProviderFor(inst) : undefined;
  const requestInit = { headers };
  // RN-OC-002: IP fixado por requisição, redirect só na mesma origem e headers configurados só para a origem do MCP.
  // Prazo dos headers acompanha o da chamada: servidor que responde em JSON só manda headers ao terminar a tool.
  const pinned = upstreamFetch({ origin: url.origin, scopedHeaders: Object.keys(headers), headersTimeoutMs: CALL_TIMEOUT_MS + 15_000 });
  const transport =
    inst.transport === 'sse'
      // O SDK já mescla requestInit.headers no GET do EventSource; reinjetar duplicava o valor ("K, K").
      ? new SSEClientTransport(url, { requestInit, authProvider, fetch: pinned })
      : new StreamableHTTPClientTransport(url, { requestInit, authProvider, fetch: pinned });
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

  async drop(id: string, expected?: LoadedInstallation) {
    const e = this.entries.get(id);
    if (!e || (expected && e.key !== this.keyOf(expected))) return;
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
  fileStore?: ResponseFileStore,
): Promise<CallToolResult> {
  if (inst.transport === 'builtin') {
    return callBuiltinTool(inst, name, args, signal, grantAllowedEndpoints, fileStore);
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

const REFRESH_COOLDOWN_MS = 15 * 60_000;

function retryWindow(now: Date): Prisma.InstallationWhereInput {
  return { OR: [{ scheduledRefreshAfter: null }, { scheduledRefreshAfter: { lte: now } }] };
}

export function scheduledToolRefreshWhere(now = new Date()): Prisma.InstallationWhereInput {
  return { status: { in: ['ok', 'error', 'pending'] }, user: { suspendedAt: null }, ...retryWindow(now) };
}

function isTemporaryOutage(err: unknown, code: UpstreamErrorCode): boolean {
  return code === 'UPSTREAM_UNREACHABLE' || code === 'UPSTREAM_TIMEOUT' || code === RUNNER_SANDBOX_UNAVAILABLE.code
    || (upstreamHttpStatus(err) ?? 0) >= 500
    // A descoberta OAuth do SDK lança Error sem campo de status, ao contrário do transporte MCP.
    || (err instanceof Error && /^HTTP 5\d\d trying to load OAuth metadata from /.test(err.message));
}

/** Atualiza o cache de tools e o status da instalação (CU-09). */
export function refreshToolCache(installationId: string): Promise<Installation>;
export function refreshToolCache(installationId: string, options: { scheduled: true }): Promise<Installation | null>;
export async function refreshToolCache(installationId: string, options?: { scheduled: true }) {
  const inst = options?.scheduled
    ? await prisma.installation.findFirst({
      where: { id: installationId, ...scheduledToolRefreshWhere() },
      include: { template: true },
    })
    : await loadInstallation(installationId);
  if (!inst || inst.status === 'disabled') return inst;

  let data: Prisma.InstallationUpdateInput;
  try {
    const tools = await expandGateway(inst, await listUpstreamTools(inst));
    data = {
      status: 'ok',
      lastError: null,
      scheduledRefreshAfter: null,
      toolCache: {
        upsert: {
          create: { tools: tools as object[] },
          update: { tools: tools as object[], refreshedAt: new Date() },
        },
      },
    };
  } catch (err) {
    const code = upstreamErrorCode(err);
    const denied = code === 'UPSTREAM_UNAUTHORIZED';
    const needsAuth = code === 'NEEDS_AUTH' || code === 'OAUTH_ISSUER_MISMATCH'
      || (inst.upstreamAuth === 'oauth' && code === 'OAUTH_CLIENT_REQUIRED');
    const failedToStart = inst.transport === 'stdio' && err instanceof Error && err.message.startsWith('falha ao iniciar o MCP:');
    const coolDown = !needsAuth && (denied || failedToStart || isTemporaryOutage(err, code));
    // RN-OC-003: lastError só com código e mensagem fixa; detalhe redigido no log técnico.
    const cfg = installationConfig(inst);
    logUpstreamError(`refresh ${installationId}`, err, [...Object.values(cfg.values ?? {}), ...(cfg.headers ?? []).map((h) => h.value)]);
    if (denied || needsAuth) await remotePool.drop(installationId, inst);
    data = {
      status: needsAuth ? 'needs_auth' : 'error',
      lastError: publicUpstreamErrorText(err),
      ...(coolDown ? { scheduledRefreshAfter: new Date(Date.now() + REFRESH_COOLDOWN_MS) } : {}),
    };
  }

  const where: Prisma.InstallationWhereUniqueInput = { id: installationId };
  if (options?.scheduled) {
    // Uma atualização em voo não sobrescreve mudanças no conector ou uma pausa do outro job.
    Object.assign(where, scheduledToolRefreshWhere(), { updatedAt: inst.updatedAt, scheduledRefreshAfter: inst.scheduledRefreshAfter });
    // O pool usa updatedAt para reutilizar a conexão em varreduras sucessivas.
    if (data.status === inst.status && data.lastError === inst.lastError) data.updatedAt = inst.updatedAt;
  }
  try {
    return await prisma.installation.update({ where, data });
  } catch (err) {
    if (options?.scheduled && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') return null;
    throw err;
  }
}

remotePool.onToolsChanged = (id) => void refreshToolCache(id);

/**
 * RN-OC-033: renova antes de expirar (tokens com expiresAt nos próximos 10 min), sob a trava do RN-OC-030.
 * Usa só o refresh do SDK (não o auth() completo): falha transitória não pode virar needs_auth nem
 * sobrescrever o verifier de um login em andamento. Revogação real (invalid_grant/client) vira needs_auth.
 */
export async function refreshExpiringOAuthTokens(limit = 100, log: (msg: string) => void = console.warn) {
  const eligible: Prisma.InstallationWhereInput = { upstreamAuth: 'oauth', status: { in: ['ok', 'error'] }, user: { suspendedAt: null } };
  const rows = await prisma.upstreamOAuthToken.findMany({
    where: {
      tokens: { not: null },
      expiresAt: { lt: new Date(Date.now() + 10 * 60_000) },
      installation: { ...eligible, ...retryWindow(new Date()) },
    },
    select: { installationId: true },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });
  let refreshed = 0;
  for (const { installationId } of rows) {
    const inst = await prisma.installation.findFirst({
      where: { id: installationId, ...eligible, ...retryWindow(new Date()) },
      include: { template: true },
    });
    if (!inst) continue;
    let provider: InstallationOAuthProvider | undefined;
    try {
      provider = oauthProviderFor(inst);
      const [tokens, client] = await Promise.all([provider.tokens(), provider.clientInformation()]);
      if (!tokens?.refresh_token || !client || !inst.url) continue;
      const fetchFn = oauthFetchFor(inst);
      const info = await discoverOAuthServerInfo(inst.url, { fetchFn });
      const next = await refreshAuthorization(info.authorizationServerUrl, {
        metadata: info.authorizationServerMetadata,
        clientInformation: client,
        refreshToken: tokens.refresh_token,
        resource: info.resourceMetadata?.resource ? new URL(info.resourceMetadata.resource) : undefined,
        addClientAuthentication: provider.addClientAuthentication,
        fetchFn,
      });
      await provider.saveTokens(next);
      refreshed++;
    } catch (err) {
      logUpstreamError(`refresh proativo ${installationId}`, err);
      const revoked = err instanceof InvalidGrantError || err instanceof InvalidClientError || err instanceof UnauthorizedClientError
        || err instanceof OAuthPinError || err instanceof NeedsAuthError;
      // Mesma instância: o compare-and-swap só apaga se o token ainda for o que falhou.
      const raced = err instanceof InvalidGrantError && provider ? !(await provider.dropTokensIfUnchanged().catch(() => true)) : false;
      if (revoked && !raced) {
        await prisma.installation.update({ where: { id: installationId }, data: { status: 'needs_auth', lastError: publicUpstreamErrorText(err) } });
        await remotePool.drop(installationId);
      } else {
        await prisma.upstreamOAuthToken.updateMany({ where: { installationId }, data: { refreshLockUntil: null } });
        if (!revoked && isTemporaryOutage(err, upstreamErrorCode(err))) {
          await prisma.installation.updateMany({
            where: { id: installationId, updatedAt: inst.updatedAt, scheduledRefreshAfter: inst.scheduledRefreshAfter },
            // A pausa não muda a configuração nem exige abrir outra conexão no pool.
            data: { scheduledRefreshAfter: new Date(Date.now() + REFRESH_COOLDOWN_MS), updatedAt: inst.updatedAt },
          });
        }
      }
    }
  }
  if (rows.length) log(`[oauth] refresh proativo: ${refreshed}/${rows.length}`);
  return { candidates: rows.length, refreshed };
}
