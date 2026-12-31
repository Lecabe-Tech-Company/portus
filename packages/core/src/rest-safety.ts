/** Wait for asynchronous work without allowing a late completion to resume execution. */
export function abortable<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup(); reject(signal.reason); };
    const cleanup = () => signal.removeEventListener('abort', abort);
    // Attach both handlers even if already aborted, to consume late rejection.
    work.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

export const REST_RESPONSE_POLICIES = ['metadata_only', 'redacted_body'] as const;
export type RestResponsePolicy = typeof REST_RESPONSE_POLICIES[number];
/** Política de todo endpoint novo: o agente recebe o corpo. A coluna no banco segue em `metadata_only`, para quem gravar sem escolher. */
export const NEW_ENDPOINT_RESPONSE_POLICY: RestResponsePolicy = 'redacted_body';

export class RestExecutionError extends Error {
  constructor(readonly code: string, message: string, readonly outcomeUnknown = false) { super(message); }
}

// Only fixed messages may cross REST execution boundaries.
const MESSAGES: Record<string, string> = {
  REST_TIMEOUT: 'Tempo limite da execução REST atingido.',
  REST_CANCELLED: 'Execução REST cancelada.',
  REST_INPUT_LIMIT: 'Requisição excede os limites REST.',
  REST_REFERENCE_INVALID: 'Referência de Secret ou Variable inválida, indisponível ou fora da origem autorizada.',
  REST_VALIDATION: 'Requisição REST inválida.',
  REST_RESPONSE_LIMIT: 'Resposta excede o limite REST.',
  UPSTREAM_HTTP_ERROR: 'API de destino retornou status sem sucesso.',
  UPSTREAM_ERROR: 'Falha na comunicação com a API de destino.',
  URL_INVALID: 'URL de destino inválida.',
  DESTINATION_DENIED: 'Destino de rede não permitido.',
  DNS_UNRESOLVED: 'Não foi possível resolver o destino.',
  HTTPS_REQUIRED: 'Credenciais exigem HTTPS.',
  REDIRECT_DOWNGRADE: 'Redirecionamento para protocolo inseguro.',
  REDIRECT_ORIGIN_DENIED: 'Redirecionamento para outra origem não permitido.',
  REDIRECT_LIMIT: 'Limite de redirecionamentos atingido.',
  ENCODING_UNSUPPORTED: 'Codificação de resposta não suportada.',
};
export function publicRestError(error: unknown, validation = false) {
  const candidate = error instanceof RestExecutionError ? error.code : 'UPSTREAM_ERROR';
  const code = validation ? 'REST_VALIDATION' : Object.hasOwn(MESSAGES, candidate) ? candidate : 'UPSTREAM_ERROR';
  return { code, error: MESSAGES[code], outcomeUnknown: error instanceof RestExecutionError && error.outcomeUnknown };
}

export function inputLimit(): never {
  throw new RestExecutionError('REST_INPUT_LIMIT', MESSAGES.REST_INPUT_LIMIT);
}

export function assertJsonDepth(value: unknown, max = 32): void {
  const stack: Array<{value: unknown; depth: number}> = [{ value, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const item = stack.pop()!;
    if (++count > 150000 || item.depth > max) inputLimit();
    if (item.value && typeof item.value === 'object') {
      for (const child of Object.values(item.value)) stack.push({value: child, depth: item.depth + 1});
    }
  }
}

/** Conservative known-value detection. No claim of arbitrary transformation detection. */
export function sensitiveVariants(values: string[]): string[] {
  const out = new Set<string>();
  for (const raw of values) {
    const candidates = [raw, raw.trim()];
    const authorization = /^(?:Bearer|Basic)\s+(.+)$/i.exec(raw.trim());
    if (authorization) {
      candidates.push(authorization[1]);
      if (/^Basic\s/i.test(raw)) {
        const decoded = Buffer.from(authorization[1], 'base64').toString('utf8');
        candidates.push(decoded, decoded.slice(decoded.indexOf(':') + 1));
      }
    }
    for (const value of candidates.filter(Boolean)) {
      out.add(value);
      out.add(JSON.stringify(value).slice(1, -1));
      try { out.add(encodeURIComponent(value)); } catch { /* invalid surrogate */ }
      out.add(Buffer.from(value).toString('base64'));
      out.add(Buffer.from(value).toString('base64url'));
    }
  }
  return [...out].filter(Boolean);
}

export function containsSensitive(value: string, variants: string[]): boolean {
  return variants.some(secret => value.includes(secret));
}
