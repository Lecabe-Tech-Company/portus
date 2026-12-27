import { z } from 'zod';

/** Campo de config de um template (SPEC §5, Template.configSchema). */
export const configFieldSchema = z.object({
  key: z.string().regex(/^[a-zA-Z0-9_]{1,64}$/),
  label: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  required: z.boolean().default(true),
  secret: z.boolean().default(false),
  target: z.enum(['env', 'header', 'arg']),
  /** Nome da env var, do header, ou flag do argumento (ex. --token). Vazio em arg = posicional. */
  name: z.string().max(120).default(''),
});
export type ConfigField = z.infer<typeof configFieldSchema>;
export const configSchemaSchema = z.array(configFieldSchema).max(50);

const NPM_EXACT = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*@\d+\.\d+\.\d+(-[\w.]+)?$/i;
const NPM_GITHUB = /^github:[\w.-]+\/[\w.-]+#[0-9a-f]{40}$/i;
const PY_EXACT = /^[A-Za-z0-9][\w.-]*(\[[\w,.-]+\])?==\d+(\.\d+)*([\w.+-]*)?$/;
const PY_GIT = /^git\+https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?@[0-9a-f]{40}$/i;

// Nome sem versão (ou com @latest): resolvido no envio para a versão exata atual.
const NPM_BARE = /^((@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*)(@latest)?$/i;
const PY_BARE = /^([A-Za-z0-9][\w.-]*(\[[\w,.-]+\])?)$/;

/** Nome de pacote sem versão, que `resolvePackageRef` sabe completar. */
export function isBarePackageRef(runtime: 'node' | 'python', ref: string): boolean {
  return runtime === 'node' ? NPM_BARE.test(ref) : PY_BARE.test(ref);
}

/**
 * Completa um nome sem versão com a última versão publicada (npm/PyPI) e devolve a referência fixada.
 * A versão continua exata no template (RN-02): atualizar exige um novo envio, que passa por revisão.
 * Referência já fixada volta igual.
 */
export async function resolvePackageRef(runtime: 'node' | 'python', ref: string): Promise<string> {
  if (!isBarePackageRef(runtime, ref)) return ref;
  const signal = AbortSignal.timeout(8000);
  if (runtime === 'node') {
    const name = NPM_BARE.exec(ref)![1];
    const res = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}/latest`, { signal });
    if (res.status === 404) throw new Error(`Pacote ${name} não encontrado no npm`);
    if (!res.ok) throw new Error(`npm respondeu ${res.status}`);
    const { version } = (await res.json()) as { version?: string };
    if (!version) throw new Error('npm não informou a versão');
    return `${name}@${version}`;
  }
  const base = ref.replace(/\[.*\]$/, '');
  const res = await fetch(`https://pypi.org/pypi/${encodeURIComponent(base)}/json`, { signal });
  if (res.status === 404) throw new Error(`Pacote ${base} não encontrado no PyPI`);
  if (!res.ok) throw new Error(`PyPI respondeu ${res.status}`);
  const { info } = (await res.json()) as { info?: { version?: string } };
  if (!info?.version) throw new Error('PyPI não informou a versão');
  return `${ref}==${info.version}`;
}

/** RN-02: só versão exata. Devolve mensagem de erro ou null. */
export function validatePackageRef(runtime: 'node' | 'python', ref: string): string | null {
  if (runtime === 'node') {
    return NPM_EXACT.test(ref) || NPM_GITHUB.test(ref)
      ? null
      : 'Use versão exata: pacote@1.2.3 ou github:owner/repo#<sha de 40 caracteres>';
  }
  return PY_EXACT.test(ref) || PY_GIT.test(ref)
    ? null
    : 'Use versão exata: pacote==1.2.3 ou git+https://github.com/owner/repo@<sha de 40 caracteres>';
}

export interface InstallationConfig {
  /** Valores dos campos do template, por key. */
  values: Record<string, string>;
  /** Headers livres (instalação remota sem template). */
  headers?: { name: string; value: string }[];
  /** Client OAuth próprio do usuário (provedores sem DCR, ex.: GitHub, Google). */
  oauthClient?: {
    clientId: string;
    clientSecret?: string;
    /** Servidor de autorização fixado para este client (RN-OC-001). Some quando o client muda. */
    pin?: { issuer: string | null; authorizationEndpoint: string | null; tokenEndpoint: string };
  };
  /** Escopos pedidos ao provedor (separados por espaço). */
  oauthScopes?: string;
  /** IDs de endpoints REST liberados nesta instalação builtin (vazio/omitido = todos os ativos). */
  endpointIds?: string[];
}

export interface StdioSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
}

/** Monta o comando do processo stdio a partir do template aprovado e dos valores do usuário. */
export function buildStdioSpec(
  template: { runtime: 'node' | 'python' | null; command: string | null; args: string[]; packageRef: string | null; configSchema: unknown },
  config: InstallationConfig,
): StdioSpec {
  if (!template.runtime || !template.packageRef) throw new Error('template stdio sem runtime/packageRef');
  const fields = configSchemaSchema.parse(template.configSchema);
  const env: Record<string, string> = {};
  const extraArgs: string[] = [];
  for (const f of fields) {
    const value = config.values[f.key];
    if (value === undefined || value === '') continue;
    if (f.target === 'env') env[f.name || f.key] = value;
    else if (f.target === 'arg') extraArgs.push(...(f.name ? [f.name, value] : [value]));
  }
  if (template.runtime === 'node') {
    // O npx só consome suas opções antes do pacote; depois dele, as flags são do MCP.
    const [first] = template.args;
    const args = first === '-y' || first === '--yes' ? template.args.slice(1) : template.args;
    return { command: '/usr/local/bin/npx', args: ['-y', template.packageRef, ...args, ...extraArgs], env };
  }
  const exe = template.command || template.packageRef.split(/[=@[]/)[0];
  return {
    command: '/usr/local/bin/uvx',
    args: ['--from', template.packageRef, exe, ...template.args, ...extraArgs],
    env,
  };
}

/** Headers para MCP remoto: campos target=header do template + headers livres. */
export function buildHeaders(configSchema: unknown, config: InstallationConfig): Record<string, string> {
  const headers: Record<string, string> = {};
  const fields = configSchema ? configSchemaSchema.parse(configSchema) : [];
  for (const f of fields) {
    const value = config.values[f.key];
    if (f.target === 'header' && value) headers[f.name || f.key] = value;
  }
  for (const h of config.headers ?? []) if (h.name && h.value) headers[h.name] = h.value;
  return headers;
}

/** Valida valores enviados pelo usuário contra o schema. Devolve erros por key. */
export function validateConfigValues(configSchema: unknown, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of configSchemaSchema.parse(configSchema)) {
    const v = values[f.key];
    if (f.required && (!v || !v.trim())) errors[f.key] = 'Obrigatório';
    if (v && v.length > 8192) errors[f.key] = 'Valor muito longo';
  }
  return errors;
}

/** Remove valores secretos para devolver ao cliente (RN-08). */
export function maskConfig(configSchema: unknown, config: InstallationConfig) {
  const fields = configSchema ? configSchemaSchema.parse(configSchema) : [];
  const secret = new Set(fields.filter((f) => f.secret).map((f) => f.key));
  const values: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(config.values)) values[k] = secret.has(k) ? null : v;
  return {
    values,
    secretKeysSet: Object.keys(config.values).filter((k) => secret.has(k) && config.values[k]),
    headers: (config.headers ?? []).map((h) => ({ name: h.name, valueSet: Boolean(h.value) })),
  };
}

export const SLUG_RE = /^[a-z0-9-]{2,40}$/;
