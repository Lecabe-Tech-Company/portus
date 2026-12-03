'use client';

/** Erro da api com mensagem em pt-BR e erros por campo (ZodPipe). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly code?: string,
  ) {
    super(message);
  }
}

/** UX-01: mensagens técnicas do framework viram instruções que a pessoa entende. */
function friendly(status: number, message: string) {
  if (/uuid is expected|Validation failed \(uuid/i.test(message)) return 'Este link não aponta para um item válido. Volte à lista e abra o item de novo.';
  if (status === 404 && /^Cannot (GET|POST|PATCH|DELETE) /.test(message)) return 'Não encontramos este item. Ele pode ter sido removido; volte à lista.';
  return message;
}

/** Motivos de erro OAuth (RFC 6749 §4.1.2.1) em pt-BR, com o que fazer. */
export function oauthReason(reason: string | null) {
  const map: Record<string, string> = {
    access_denied: 'a autorização foi cancelada ou negada na tela do provedor. Clique em Autorizar de novo e aceite as permissões.',
    invalid_scope: 'o provedor recusou as permissões pedidas. Confira os escopos na configuração OAuth do conector.',
    unauthorized_client: 'o app OAuth não tem permissão para este fluxo. Confira o Client ID e a URL de callback no provedor.',
    invalid_client: 'o Client ID ou o Client Secret está errado. Confira o app OAuth na configuração do conector.',
    server_error: 'o provedor teve um erro temporário. Tente de novo em alguns minutos.',
    temporarily_unavailable: 'o provedor está indisponível agora. Tente de novo em alguns minutos.',
    missing_code: 'o provedor voltou sem o código de autorização. Tente autorizar de novo.',
  };
  if (!reason) return 'erro desconhecido. Tente autorizar de novo.';
  return map[reason] ?? reason;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function request<T>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    signal,
    headers: {
      // CSRF (SPEC §9.3): a api só aceita mutações com este header.
      'X-Requested-With': 'plugway',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = data?.message;
    const message = friendly(res.status, Array.isArray(raw) ? raw.join(', ') : typeof raw === 'string' ? raw : (raw?.message ?? 'Algo deu errado. Tente de novo.'));
    const fields = data?.fields ?? raw?.fields ?? {};
    throw new ApiError(res.status, message, fields, data?.code ?? raw?.code);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
};

export function errorMessage(err: unknown) {
  return err instanceof ApiError ? err.message : 'Não foi possível conectar ao Plugway. Tente de novo.';
}

export function fieldErrors(err: unknown): Record<string, string> {
  return err instanceof ApiError ? err.fields : {};
}
