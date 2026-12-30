import type { HeaderRow } from '@/components/config-fields';
import { diagnoseConnector, isCustomRemote } from '@/components/connector/diagnosis';
import { toolsLabel } from '@/components/connector/format';
import { oauthPayload, type OAuthClientValue } from '@/components/oauth-client-fields';
import { slugify } from '@/lib/hooks';
import type { InstallationDetail, OAuthRegistrationInfo, Template } from '@/lib/types';

/** O que está sendo conectado: um endereço novo, um item do catálogo ou um conector que já existe. */
export type ConnectTarget =
  | { kind: 'url' }
  | { kind: 'catalog'; template: Template }
  | { kind: 'installed'; inst: InstallationDetail };

export type ConnectMethod = 'oauth' | 'app' | 'bearer' | 'key' | 'none' | 'fields' | 'endpoints';

export const METHODS: Record<ConnectMethod, { name: string; text: string }> = {
  oauth: { name: 'Login no provedor', text: 'Você entra na sua conta e autoriza. É OAuth, e o Plugway renova o acesso sozinho.' },
  app: { name: 'Login com o seu app OAuth', text: 'Para provedores que exigem um app cadastrado por você.' },
  bearer: { name: 'Token Bearer', text: 'Você gera um token no provedor e cola aqui.' },
  key: { name: 'Chave em header', text: 'Para servidores que usam um header próprio, como X-API-Key.' },
  none: { name: 'Sem autenticação', text: 'Para servidores abertos, que respondem sem pedir credencial.' },
  fields: { name: 'Dados de acesso', text: 'O conector pede alguns dados seus para funcionar.' },
  endpoints: { name: 'Endpoints das suas APIs', text: 'Roda dentro do Plugway. Você escolhe o que os agentes alcançam.' },
};

const REMOTE_METHODS: ConnectMethod[] = ['oauth', 'app', 'bearer', 'key', 'none'];

export interface ConnectValues {
  name: string;
  slug: string;
  logoUrl: string | null;
  url: string;
  transport: 'http' | 'sse';
  token: string;
  headers: HeaderRow[];
  oauth: OAuthClientValue;
  /** Campos pedidos pelo catálogo (configSchema). */
  fields: Record<string, string>;
  /** null libera todos os endpoints ativos. */
  endpointIds: string[] | null;
}

export type ConnectErrors = Record<string, string>;

export const isLogin = (method: ConnectMethod) => method === 'oauth' || method === 'app';

export const targetTemplate = (target: ConnectTarget) => (target.kind === 'catalog' ? target.template : target.kind === 'installed' ? target.inst.template : null);

export const targetName = (target: ConnectTarget, values: ConnectValues) =>
  (target.kind === 'installed' ? target.inst.name : target.kind === 'catalog' ? target.template.name : values.name.trim()) || 'o servidor';

export function initialValues(target: ConnectTarget): ConnectValues {
  const base: ConnectValues = {
    name: '', slug: '', logoUrl: null, url: '', transport: 'http', token: '',
    headers: [{ name: 'X-API-Key', value: '' }], oauth: { clientId: '', clientSecret: '', scopes: '' }, fields: {}, endpointIds: null,
  };
  if (target.kind === 'catalog') return { ...base, name: target.template.name, slug: target.template.slug };
  if (target.kind === 'url') return base;
  const { config, oauth, endpointIds } = target.inst;
  return {
    ...base,
    headers: config.headers.length ? config.headers.map((header) => ({ ...header, value: '' })) : base.headers,
    oauth: { clientId: oauth?.clientId ?? '', clientSecret: '', scopes: oauth?.scopes ?? '' },
    fields: Object.fromEntries(Object.entries(config.values).map(([key, value]) => [key, value ?? ''])),
    endpointIds: endpointIds?.length ? endpointIds : null,
  };
}

/** Como o conector instalado se conecta hoje. */
export function currentMethod(inst: InstallationDetail): ConnectMethod {
  if (inst.transport === 'builtin') return 'endpoints';
  if (inst.oauth) return inst.oauth.clientId ? 'app' : 'oauth';
  if (inst.template) return inst.template.configSchema.length ? 'fields' : 'none';
  if (inst.upstreamAuth === 'none') return 'none';
  const [first, ...others] = inst.config.headers;
  return !others.length && first?.name.toLowerCase() === 'authorization' ? 'bearer' : 'key';
}

/** Formas de conectar que valem para o alvo, com a mais simples primeiro. */
export function availableMethods(target: ConnectTarget, registration: OAuthRegistrationInfo | null): ConnectMethod[] {
  if (target.kind === 'url' || (target.kind === 'installed' && isCustomRemote(target.inst))) return REMOTE_METHODS;
  const template = targetTemplate(target)!;
  if (template.transport === 'builtin') return ['endpoints'];
  if (template.upstreamAuth !== 'oauth') return [template.configSchema.length ? 'fields' : 'none'];
  // Sem cadastro automático e sem app do Plugway, só resta o app da própria pessoa.
  const plugwayApp = template.official || (target.kind === 'catalog' ? !registration?.needsClient : target.inst.oauth?.templateClient);
  return registration?.mode === 'manual' && !plugwayApp ? ['app'] : ['oauth', 'app'];
}

/** A credencial de hoje continua guardada e dá para só testar de novo, sem digitar nada. */
export function savedCredential(target: ConnectTarget, method: ConnectMethod): string | null {
  if (target.kind !== 'installed' || method !== currentMethod(target.inst)) return null;
  const { config, oauth, template } = target.inst;
  if (method === 'app') return oauth?.hasClientSecret ? 'Client ID e Client Secret salvos' : 'Client ID salvo';
  if (method === 'bearer' && config.headers[0]?.valueSet) return 'O token atual continua salvo';
  if (method === 'key' && config.headers.some((header) => header.valueSet)) return `Salvo: ${config.headers.map((header) => header.name).join(', ')}`;
  if (method === 'fields' && template?.configSchema.every((field) => !field.required || config.values[field.key] || config.secretKeysSet.includes(field.key))) return 'Os dados atuais continuam salvos';
  return null;
}

export function validate(target: ConnectTarget, method: ConnectMethod, values: ConnectValues, registration: OAuthRegistrationInfo | null, saved: boolean): ConnectErrors {
  const errors: ConnectErrors = {};
  if (target.kind === 'url') {
    if (!values.name.trim()) errors.name = 'Dê um nome ao conector.';
    if (!isHttps(values.url)) errors.url = 'Informe um endereço que comece com https://.';
  }
  if (saved) return errors;
  if (method === 'bearer' && !values.token.trim()) errors.token = 'Cole o token para continuar.';
  if (method === 'key' && !values.headers.some((row) => row.name.trim() && (row.value || row.valueSet))) errors.headers = 'Informe o nome do header e a chave.';
  if (method === 'endpoints' && values.endpointIds?.length === 0) errors.endpointIds = 'Escolha ao menos um endpoint ou libere todos.';
  if (method === 'app') {
    const guide = registration?.guide;
    const keepsSecret = target.kind === 'installed' && target.inst.oauth?.hasClientSecret && values.oauth.clientId.trim() === target.inst.oauth.clientId;
    if (!values.oauth.clientId.trim()) errors['oauthClient.clientId'] = 'Informe o Client ID do seu app OAuth.';
    if (guide?.requiresSecret && !values.oauth.clientSecret && !keepsSecret) errors['oauthClient.clientSecret'] = `O ${guide.name} exige o Client Secret.`;
  }
  return errors;
}

const FIELDS_WITH_MESSAGE = /^(name|slug|url|logoUrl|token|oauthScopes|oauthClient\.client(Id|Secret)|values\..+)$/;

/** Primeiro erro que nenhum campo mostra. Fica ao lado do botão, para o envio nunca falhar calado. */
export function looseError(errors: ConnectErrors) {
  return errors.form ?? Object.entries(errors).find(([key, message]) => message && !FIELDS_WITH_MESSAGE.test(key))?.[1];
}

export function isHttps(value: string) {
  try {
    return new URL(value.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Nome sugerido pelo endereço: "mcp.linear.app" vira "Linear". */
export function nameFromUrl(value: string) {
  const word = new URL(value.trim()).hostname.replace(/^(mcp|api|www)\./, '').split('.')[0];
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function authBody(method: ConnectMethod, { token, headers, oauth }: ConnectValues) {
  if (method === 'oauth') return { upstreamAuth: 'oauth', oauthScopes: oauth.scopes.trim() || undefined };
  if (method === 'app') return { upstreamAuth: 'oauth', ...oauthPayload(oauth) };
  // Quem cola "Bearer xyz" não ganha o prefixo duas vezes.
  if (method === 'bearer') return { upstreamAuth: 'headers', headers: [{ name: 'Authorization', value: `Bearer ${token.trim().replace(/^bearer\s+/i, '')}` }] };
  if (method === 'key') return { upstreamAuth: 'headers', headers: headers.filter((row) => row.name.trim()).map(({ name, value }) => ({ name, value })) };
  return { upstreamAuth: 'none' };
}

/** Corpo de POST /installations. */
export function createBody(target: Exclude<ConnectTarget, { kind: 'installed' }>, method: ConnectMethod, values: ConnectValues) {
  const common = { name: values.name.trim(), slug: values.slug || slugify(values.name), ...(values.logoUrl ? { logoUrl: values.logoUrl } : {}) };
  if (target.kind === 'url') return { source: 'remote', ...common, url: values.url.trim(), transport: values.transport, ...authBody(method, values) };
  const { upstreamAuth: _fixed, ...login } = isLogin(method) ? authBody(method, values) : { upstreamAuth: '' };
  return {
    source: 'template', templateId: target.template.id, ...common, ...login,
    ...(method === 'endpoints' ? { endpointIds: values.endpointIds ?? [] } : { values: values.fields }),
  };
}

/** Só os campos do catálogo que mudaram; segredo vazio mantém o que está salvo. */
function changedFields(inst: InstallationDetail, values: ConnectValues) {
  const changed = Object.entries(values.fields).filter(([key, value]) => value !== '' && value !== (inst.config.values[key] ?? ''));
  return changed.length ? { values: Object.fromEntries(changed) } : null;
}

/** Corpo de PATCH /installations/:id. `null` quando nada muda e basta testar de novo. */
export function updateBody(inst: InstallationDetail, method: ConnectMethod, values: ConnectValues, saved: boolean) {
  if (saved) return null;
  if (method === 'endpoints') return { endpointIds: values.endpointIds ?? [] };
  if (method === 'fields') return { values: values.fields };
  const custom = isCustomRemote(inst);
  // O catálogo pode pedir dados além do acesso, como o endereço da conta; eles valem em qualquer forma de conectar.
  const fields = changedFields(inst, values);
  if (method === 'oauth') {
    const scopes = values.oauth.scopes.trim();
    const changed = !inst.oauth || inst.oauth.clientId || scopes !== (inst.oauth.scopes ?? '');
    const login = changed ? { ...(custom ? { upstreamAuth: 'oauth' } : {}), oauthClient: null, oauthScopes: scopes } : null;
    return login || fields ? { ...login, ...fields } : null;
  }
  if (method === 'none') return custom && inst.upstreamAuth !== 'none' ? { upstreamAuth: 'none' } : fields;
  const { upstreamAuth, ...body } = authBody(method, values);
  return { ...(custom ? { upstreamAuth } : {}), ...body, ...fields, ...(method === 'app' ? { oauthScopes: values.oauth.scopes.trim() } : {}) };
}

/** Frase da ficha: o que a pessoa ganha ou, na reconexão, o que está acontecendo. */
export function targetText(target: ConnectTarget, registration: OAuthRegistrationInfo | null) {
  if (target.kind === 'url') return 'Informe o endereço, e o Plugway descobre se o servidor pede login OAuth.';
  if (target.kind === 'catalog') return target.template.description;
  const { inst } = target;
  return diagnoseConnector(inst, registration)?.text ?? `Conectado, com ${toolsLabel(inst.tools.length)}. Você pode refazer o acesso ou trocar a forma de conectar.`;
}
