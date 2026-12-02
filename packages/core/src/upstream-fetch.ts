import { NetworkPolicyError, resolvePublicDestination } from './net';
import { assertRedirectOrigin, isSensitiveHeader, pinnedHttpRequest } from './pinned-http';

/**
 * fetch para MCP remoto (Streamable HTTP / SSE) e OAuth upstream (RN-OC-002).
 *
 * - Cada requisição (e cada hop de redirect) resolve o DNS, autoriza todos os IPs pela política E1-01
 *   e conecta direto ao IP aprovado (sem segunda resolução: fecha DNS rebinding).
 * - Endpoints vindos de metadados OAuth (token, registro, autorização) passam pela mesma política.
 * - Redirect só na mesma origem, no máximo 5; `redirect: 'manual'` devolve a resposta 3xx sem seguir
 *   (o SDK do MCP usa esse modo e segue sozinho apenas dentro da origem).
 * - Headers configurados na instalação (`scopedHeaders`) só vão para a origem do MCP: o SDK mescla
 *   `requestInit.headers` também nas chamadas OAuth, que vão a outro host.
 */
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type UpstreamFetchOptions = {
  /** Origem do MCP. Headers de `scopedHeaders` só são enviados a ela. */
  origin?: string;
  /** Nomes de headers configurados na instalação (case-insensitive). */
  scopedHeaders?: string[];
  /** Prazo para receber os headers da resposta (o corpo pode ser um stream longo). */
  headersTimeoutMs?: number;
  /** Ponto de teste: resolvedor DNS. Produção usa o padrão. */
  resolve?: typeof resolvePublicDestination;
};

const MAX_REDIRECTS = 5;
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const DEFAULT_HEADERS_TIMEOUT_MS = 30_000;
const SENSITIVE_PARAMS = /(^|&)(client_secret|code_verifier|refresh_token|code|assertion|client_assertion)=/;

function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};
  return Object.fromEntries(new Headers(headers).entries());
}

function bodyText(body: BodyInit | null | undefined): string | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  throw new NetworkPolicyError('BODY_UNSUPPORTED', 'Corpo de requisição não suportado no transporte upstream');
}

function linkedSignal(parent: AbortSignal | null | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(parent?.reason);
  if (parent?.aborted) controller.abort(parent.reason);
  else parent?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(
    () => controller.abort(new NetworkPolicyError('UPSTREAM_TIMEOUT', 'O servidor de destino não respondeu a tempo')),
    timeoutMs,
  );
  timer.unref?.();
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

export function upstreamFetch(options: UpstreamFetchOptions = {}): FetchLike {
  const scoped = new Set((options.scopedHeaders ?? []).map((h) => h.toLowerCase()));
  const timeoutMs = options.headersTimeoutMs ?? DEFAULT_HEADERS_TIMEOUT_MS;
  const resolve = options.resolve ?? resolvePublicDestination;

  return async (input, init = {}) => {
    if (typeof input !== 'string' && !(input instanceof URL)) {
      throw new NetworkPolicyError('REQUEST_UNSUPPORTED', 'Requisição upstream não suportada');
    }
    let url = new URL(String(input));
    let method = (init.method ?? 'GET').toUpperCase();
    let body = bodyText(init.body);
    const mode = init.redirect ?? 'follow';
    const baseHeaders = headerRecord(init.headers);
    const { signal, done } = linkedSignal(init.signal, timeoutMs);

    try {
      for (let hop = 0; ; hop++) {
        const headers: Record<string, string> = {};
        const sameOrigin = !options.origin || url.origin === options.origin;
        for (const [name, value] of Object.entries(baseHeaders)) {
          if (!sameOrigin && scoped.has(name)) continue;
          headers[name] = value;
        }
        if (body !== undefined && init.body instanceof URLSearchParams && !headers['content-type']) {
          headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
        }
        const sensitive = Object.keys(headers).some((h) => isSensitiveHeader(h) || scoped.has(h))
          || (body !== undefined && SENSITIVE_PARAMS.test(body));
        const response = await pinnedHttpRequest(url, { method, headers, body, signal, sensitive }, resolve);
        const location = REDIRECT.has(response.status) ? response.headers.get('location') : null;
        if (!location || mode === 'manual') return response;
        await response.body?.cancel().catch(() => undefined);
        if (mode === 'error') throw new NetworkPolicyError('REDIRECT_DENIED', 'Redirecionamento não permitido');
        if (hop >= MAX_REDIRECTS) throw new NetworkPolicyError('REDIRECT_LIMIT', 'Redirecionamentos demais');
        const next = new URL(location, url);
        assertRedirectOrigin(url, next);
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== 'GET' && method !== 'HEAD')) {
          method = 'GET';
          body = undefined;
          delete baseHeaders['content-type'];
          delete baseHeaders['content-length'];
        }
        url = next;
      }
    } catch (error) {
      // Prazo nosso: devolve o erro de política (UPSTREAM_TIMEOUT) em vez do AbortError genérico.
      if (signal.aborted && signal.reason instanceof NetworkPolicyError) throw signal.reason;
      throw error;
    } finally {
      done();
    }
  };
}
