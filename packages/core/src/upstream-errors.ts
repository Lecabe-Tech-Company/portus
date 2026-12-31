import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { SseError } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { OAuthError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { RunnerSandboxUnavailableError, RUNNER_SANDBOX_UNAVAILABLE } from '@plugway/shared';
import { NetworkPolicyError } from './net';

/**
 * Erros públicos de conectores (RN-OC-003, RN-SBX-01).
 * O agente, o painel (`lastError`) e o `CallLog` recebem só código estável + mensagem fixa.
 * O log técnico traz detalhes filtrados, sem o corpo das respostas de erro HTTP do transporte.
 */
export type UpstreamErrorCode =
  | 'NEEDS_AUTH'
  | 'OAUTH_ISSUER_MISMATCH'
  | 'OAUTH_ERROR'
  | 'OAUTH_CLIENT_REQUIRED'
  | 'UPSTREAM_UNAUTHORIZED'
  | 'UPSTREAM_NOT_FOUND'
  | 'NETWORK_POLICY'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_UNREACHABLE'
  | 'UPSTREAM_UNAVAILABLE'
  | typeof RUNNER_SANDBOX_UNAVAILABLE.code;

export class NeedsAuthError extends Error {
  constructor(message = 'Autorização OAuth do MCP de destino necessária') {
    super(message);
    this.name = 'NeedsAuthError';
  }
}

/** Servidor de autorização descoberto difere do fixado para o client estático (RN-OC-001). */
export class OAuthPinError extends Error {
  readonly code = 'OAUTH_ISSUER_MISMATCH' as const;
  constructor(message = 'Servidor de autorização diferente do configurado para este conector') {
    super(message);
    this.name = 'OAuthPinError';
  }
}

const MESSAGES: Record<UpstreamErrorCode, string> = {
  NEEDS_AUTH: 'O MCP de destino precisa de nova autorização.',
  OAUTH_ISSUER_MISMATCH: 'O servidor de autorização anunciado pelo MCP difere do configurado para este conector. A conexão foi bloqueada por segurança; avise o administrador.',
  OAUTH_ERROR: 'O provedor OAuth recusou a solicitação.',
  OAUTH_CLIENT_REQUIRED: 'O provedor não aceita registro automático de cliente. Informe o Client ID (e o Secret, se houver) do seu app OAuth.',
  UPSTREAM_UNAUTHORIZED: 'O MCP de destino recusou as credenciais. Confira a chave ou o token configurado.',
  UPSTREAM_NOT_FOUND: 'O endereço do MCP de destino não foi encontrado ou não aceita este método. Confira a URL.',
  NETWORK_POLICY: 'O destino foi bloqueado pela política de rede do Plugway.',
  UPSTREAM_TIMEOUT: 'O MCP de destino não respondeu a tempo.',
  UPSTREAM_UNREACHABLE: 'Não foi possível conectar ao MCP de destino.',
  UPSTREAM_UNAVAILABLE: 'O MCP de destino está indisponível ou respondeu com erro.',
  [RUNNER_SANDBOX_UNAVAILABLE.code]: RUNNER_SANDBOX_UNAVAILABLE.message,
};

/** Códigos de erro OAuth (RFC 6749 §5.2) que não carregam dado do usuário. */
const OAUTH_CODES = new Set([
  'invalid_request', 'invalid_client', 'invalid_grant', 'unauthorized_client', 'unsupported_grant_type',
  'invalid_scope', 'access_denied', 'server_error', 'temporarily_unavailable', 'invalid_token',
  'insufficient_scope', 'invalid_client_metadata', 'invalid_redirect_uri',
]);

/** Status HTTP do erro de transporte do SDK (não é dado sensível). */
export function upstreamHttpStatus(err: unknown): number | undefined {
  if ((err instanceof StreamableHTTPError || err instanceof SseError) && typeof err.code === 'number' && err.code >= 100 && err.code < 600) {
    return err.code;
  }
  return undefined;
}

export function upstreamErrorCode(err: unknown): UpstreamErrorCode {
  if (err instanceof RunnerSandboxUnavailableError) return RUNNER_SANDBOX_UNAVAILABLE.code;
  if (err instanceof OAuthPinError) return 'OAUTH_ISSUER_MISMATCH';
  const status = upstreamHttpStatus(err);
  if (status === 401 || status === 403) return 'UPSTREAM_UNAUTHORIZED';
  if (status === 404 || status === 405) return 'UPSTREAM_NOT_FOUND';
  if (status !== undefined) return 'UPSTREAM_UNAVAILABLE';
  if (err instanceof Error && /does not support dynamic client registration/i.test(err.message)) return 'OAUTH_CLIENT_REQUIRED';
  if (err instanceof UnauthorizedError || err instanceof NeedsAuthError) return 'NEEDS_AUTH';
  if (err instanceof NetworkPolicyError) return err.code === 'UPSTREAM_TIMEOUT' ? 'UPSTREAM_TIMEOUT' : 'NETWORK_POLICY';
  if (err instanceof OAuthError) return 'OAUTH_ERROR';
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return 'UPSTREAM_TIMEOUT';
  const sys = (err as { code?: unknown; cause?: { code?: unknown } } | null)?.code ?? (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  if (typeof sys === 'string' && /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|CERT_|ERR_TLS|DEPTH_ZERO|UNABLE_TO_VERIFY)/.test(sys)) {
    return sys === 'ETIMEDOUT' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE';
  }
  return 'UPSTREAM_UNAVAILABLE';
}

/** `invalid_grant` etc.: só o código RFC, nunca a descrição do provedor. */
function oauthCode(err: unknown): string | undefined {
  if (!(err instanceof OAuthError)) return undefined;
  const code = (err as OAuthError & { errorCode?: string }).errorCode;
  return code && OAUTH_CODES.has(code) ? code : undefined;
}

export function publicUpstreamError(err: unknown): { code: UpstreamErrorCode; message: string; oauthCode?: string; httpStatus?: number } {
  const code = upstreamErrorCode(err);
  const rfc = oauthCode(err);
  const status = upstreamHttpStatus(err);
  const detail = rfc ?? (status ? `HTTP ${status}` : undefined);
  return {
    code,
    message: MESSAGES[code] + (detail ? ` (${detail})` : ''),
    ...(rfc ? { oauthCode: rfc } : {}),
    ...(status ? { httpStatus: status } : {}),
  };
}

/** Texto gravado em `lastError` e no `CallLog`: código + mensagem fixa. */
export function publicUpstreamErrorText(err: unknown): string {
  const { code, message } = publicUpstreamError(err);
  return `${code}: ${message}`;
}

const REDACTIONS: [RegExp, string][] = [
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [omitido]'],
  [/\b(access_token|refresh_token|id_token|code_verifier|client_secret|code|token|assertion|client_assertion|password)(["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi, '$1$2[omitido]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, '[jwt omitido]'],
];

/** Remove credenciais conhecidas de um texto de log técnico. `extra`: valores secretos da instalação. */
export function redactSecrets(text: string, extra: (string | null | undefined)[] = []): string {
  let out = text;
  for (const value of extra) {
    if (value && value.length >= 4) out = out.split(value).join('[omitido]');
  }
  for (const [re, replacement] of REDACTIONS) out = out.replace(re, replacement);
  return out.slice(0, 2000);
}

/** Linha de log técnico sem segredos, correlacionável por trace. */
export function logUpstreamError(context: string, err: unknown, extra: (string | null | undefined)[] = [], traceId?: string) {
  const httpStatus = upstreamHttpStatus(err);
  // O SDK inclui o corpo da resposta HTTP no próprio err.message.
  const detail = httpStatus === undefined
    ? redactSecrets(err instanceof Error ? `${err.name}: ${err.message}` : String(err), extra).replace(/[\r\n\u2028\u2029]+[ \t]*/g, ' ')
    : `httpStatus=${httpStatus}`;
  console.warn(`[upstream] ${context}${traceId ? ` trace=${traceId}` : ''} code=${upstreamErrorCode(err)} ${detail}`);
}
