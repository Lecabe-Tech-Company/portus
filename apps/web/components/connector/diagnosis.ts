import type { InstallationStatus, OAuthRegistrationInfo, Transport, UpstreamAuth } from '@/lib/types';
import { toolsLabel } from './format';

/** O que resolve o problema: entrar na conta, refazer o acesso, revisar o endereço, ver as chamadas com erro ou religar. */
export type ConnectorFix = 'authorize' | 'reconnect' | 'settings' | 'errors' | 'enable';

const SEE_ERRORS = { kind: 'errors', label: 'Ver erros' } as const;

/** Vermelho pede acesso; amarelo diz que o conector falha; neutro só informa. */
export interface Diagnosis {
  tone: 'warning' | 'danger' | 'neutral';
  text: string;
  fix?: { kind: ConnectorFix; label: string };
  /** A falha pode ter passado: vale conferir de novo e mostrar o erro original. */
  canRetry?: boolean;
}

/** O que o diagnóstico precisa saber. Serve tanto o detalhe quanto o item da lista de conectores. */
export interface DiagnosableConnector {
  status: InstallationStatus;
  lastError: string | null;
  transport: Transport;
  upstreamAuth: UpstreamAuth;
  template: object | null;
  /** O detalhe traz as ferramentas; a lista, só a contagem. */
  tools?: readonly unknown[];
  toolCount?: number;
}

type ErrorKind = 'needs_auth' | 'no_dcr' | 'unauthorized' | 'not_found' | 'network' | 'generic';

const KIND_BY_CODE: Record<string, ErrorKind> = {
  OAUTH_CLIENT_REQUIRED: 'no_dcr',
  UPSTREAM_UNAUTHORIZED: 'unauthorized',
  UPSTREAM_NOT_FOUND: 'not_found',
  UPSTREAM_TIMEOUT: 'network',
  UPSTREAM_UNREACHABLE: 'network',
  NETWORK_POLICY: 'network',
};

// Registros antigos guardam a mensagem bruta, sem o código estável (RN-OC-003).
const KIND_BY_TEXT: [RegExp, ErrorKind][] = [
  [/does not support dynamic client registration|registration_endpoint|não aceita registro/i, 'no_dcr'],
  [/\b(401|403)\b|unauthorized|forbidden|invalid.*(token|key|api.?key|auth)|missing.*auth/i, 'unauthorized'],
  [/\b(404|405)\b|not found|method not allowed/i, 'not_found'],
  [/fetch failed|enotfound|econnrefused|econnreset|etimedout|timeout|aborted|network/i, 'network'],
];

const CODE_PREFIX = /^([A-Z_]+):\s*/;

function errorKind(status: InstallationStatus, lastError: string): ErrorKind {
  const code = CODE_PREFIX.exec(lastError)?.[1];
  if (code === 'OAUTH_CLIENT_REQUIRED') return 'no_dcr';
  if (status === 'needs_auth') return 'needs_auth';
  if (code) return KIND_BY_CODE[code] ?? 'generic';
  return KIND_BY_TEXT.find(([pattern]) => pattern.test(lastError))?.[1] ?? 'generic';
}

export const isCustomRemote = (inst: Pick<DiagnosableConnector, 'template' | 'transport'>) => !inst.template && (inst.transport === 'http' || inst.transport === 'sse');

/** Explica em uma frase por que o conector não está pronto e o que fazer. `null` quando está tudo certo. */
export function diagnoseConnector(inst: DiagnosableConnector, registration?: OAuthRegistrationInfo | null): Diagnosis | null {
  if (inst.status === 'ok') return null;
  if (inst.status === 'pending') {
    return { tone: 'neutral', text: 'Conectando e buscando as ferramentas. Um pacote novo pode levar até um minuto na primeira vez.' };
  }
  if (inst.status === 'disabled') {
    return { tone: 'neutral', text: 'Desativado. Os agentes não recebem as ferramentas dele.', fix: { kind: 'enable', label: 'Ativar' } };
  }

  const custom = isCustomRemote(inst);
  const kind = errorKind(inst.status, inst.lastError ?? '');
  const toolCount = inst.tools?.length ?? inst.toolCount ?? 0;
  const provider = registration?.guide?.name;

  if (kind === 'no_dcr' || (kind === 'needs_auth' && registration?.needsClient)) {
    return {
      tone: 'danger',
      text: `${provider ? `O ${provider}` : 'Este provedor'} não cadastra o Plugway sozinho. Informe um app OAuth seu para entrar.`,
      fix: { kind: 'reconnect', label: 'Informar app OAuth' },
    };
  }
  if (kind === 'needs_auth') {
    const tools = toolCount ? toolsLabel(toolCount) : 'ferramentas';
    return { tone: 'danger', text: `Entre na sua conta do provedor para liberar as ${tools}.`, fix: { kind: 'authorize', label: 'Autorizar' } };
  }
  if (kind === 'unauthorized') {
    if (inst.upstreamAuth === 'oauth') {
      return { tone: 'danger', canRetry: true, text: 'A autorização venceu ou foi recusada. Entre de novo na sua conta.', fix: { kind: 'authorize', label: 'Entrar de novo' } };
    }
    if (custom && inst.upstreamAuth === 'none') {
      return { tone: 'danger', canRetry: true, text: 'O servidor recusou a conexão sem credencial. Escolha como ele pede para conectar.', fix: { kind: 'reconnect', label: 'Escolher acesso' } };
    }
    return { tone: 'danger', canRetry: true, text: 'O servidor recusou a credencial. Confira se está ativa e copiada por inteiro.', fix: { kind: 'reconnect', label: 'Trocar credencial' } };
  }
  if (kind === 'not_found') {
    return {
      tone: 'warning',
      canRetry: true,
      text: 'O servidor respondeu, mas não há um MCP neste endereço. Ele costuma terminar em /mcp ou /sse.',
      fix: custom ? { kind: 'settings', label: 'Revisar endereço' } : SEE_ERRORS,
    };
  }
  if (kind === 'network') {
    return {
      tone: 'warning',
      canRetry: true,
      text: 'O servidor não respondeu. Confira se o endereço está no ar e tente de novo.',
      fix: custom ? { kind: 'settings', label: 'Revisar endereço' } : SEE_ERRORS,
    };
  }
  return {
    tone: 'warning',
    canRetry: true,
    text: inst.lastError?.replace(CODE_PREFIX, '') || 'Não foi possível conectar. Confira o acesso e tente de novo.',
    // Quem já funcionou costuma estar só fora do ar; quem nunca trouxe ferramentas precisa rever o acesso.
    fix: toolCount || inst.transport === 'builtin' ? SEE_ERRORS : { kind: 'reconnect', label: 'Refazer acesso' },
  };
}
