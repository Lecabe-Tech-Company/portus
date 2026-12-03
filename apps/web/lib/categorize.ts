/**
 * UX-01: categorias e risco derivados do nome, para agrupar tools, endpoints e skills.
 * Puro (sem React) para poder ser testado no Node.
 */

export type Risk = 'read' | 'write' | 'delete';

const READ_VERBS = new Set([
  'list', 'get', 'search', 'find', 'fetch', 'read', 'query', 'view', 'retrieve', 'download', 'describe', 'show',
  'lookup', 'check', 'count', 'export', 'inspect', 'preview', 'resolve', 'analyze', 'browse', 'status', 'whoami', 'me',
]);
const DELETE_VERBS = new Set(['delete', 'remove', 'destroy', 'purge', 'drop', 'revoke', 'cancel', 'trash', 'archive', 'dismiss', 'uninstall', 'reset']);
const ALL_VERBS = new Set([...READ_VERBS, ...DELETE_VERBS, 'create', 'update', 'add', 'set', 'edit', 'move', 'merge', 'push', 'post',
  'send', 'run', 'execute', 'deploy', 'restart', 'start', 'stop', 'apply', 'publish', 'upload', 'write', 'patch', 'put', 'rerun',
  'schedule', 'respond', 'duplicate', 'fork', 'finalize', 'generate', 'spawn', 'restore', 'invite', 'assign', 'close', 'open', 'enable', 'disable']);

/** Quebra snake_case, kebab-case, camelCase e espaços em palavras minúsculas. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function singular(w: string) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 3 && w.endsWith('ses')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Risco pelo verbo do nome. undefined quando o nome não começa por um verbo conhecido. */
export function riskFromName(name: string): Risk | undefined {
  const w = words(name);
  if (w.some((x) => DELETE_VERBS.has(x))) return 'delete';
  if (!w.length || !ALL_VERBS.has(w[0])) return undefined;
  return READ_VERBS.has(w[0]) ? 'read' : 'write';
}

const RANK: Record<Risk, number> = { read: 0, write: 1, delete: 2 };

/**
 * Risco conservador: o maior entre o que o nome indica e o que o MCP declara (readOnlyHint).
 * Assim "delete_page" nunca aparece como leitura, mesmo que o servidor diga o contrário.
 */
export function toolRisk(name: string, readOnly?: boolean): Risk {
  const byName = riskFromName(name);
  const byHint: Risk | undefined = readOnly === true ? 'read' : readOnly === false ? 'write' : undefined;
  const candidates = [byName, byHint].filter(Boolean) as Risk[];
  if (!candidates.length) return 'write';
  return candidates.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
}

export const RISK_LABEL: Record<Risk, string> = { read: 'Leitura', write: 'Altera dados', delete: 'Exclui' };

/** Recurso do nome da tool: "list_pull_requests" → "pull request"; "get_issue" → "issue". */
export function toolResource(name: string): string {
  const w = words(name);
  const rest = w.length > 1 && ALL_VERBS.has(w[0]) ? w.slice(1) : w;
  const meaningful = rest.filter((x) => !['by', 'for', 'with', 'from', 'to', 'the', 'a', 'all', 'my', 'id', 'details', 'info'].includes(x));
  const core = (meaningful.length ? meaningful : rest).slice(0, 2).map(singular);
  return core.join(' ') || 'geral';
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Agrupa nomes por categoria. Categorias com um só item vão para "Outras",
 * e a primeira palavra do recurso é usada quando o recurso completo fica disperso.
 */
export function categorize<T>(items: T[], nameOf: (t: T) => string, explicit?: (t: T) => string | null | undefined): Map<string, T[]> {
  const full = new Map<string, T[]>();
  for (const it of items) {
    const key = explicit?.(it)?.trim() || toolResource(nameOf(it));
    full.set(key, [...(full.get(key) ?? []), it]);
  }
  // Recursos compostos ("pull request", "pull request review") se juntam pela primeira palavra quando ficam pequenos.
  const merged = new Map<string, T[]>();
  for (const [key, list] of full) {
    const head = list.length < 2 && !explicit ? key.split(' ')[0] : key;
    merged.set(head, [...(merged.get(head) ?? []), ...list]);
  }
  const out = new Map<string, T[]>();
  const others: T[] = [];
  for (const [key, list] of [...merged].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    if (list.length < 2 && merged.size > 3) others.push(...list);
    else out.set(capital(key), list);
  }
  if (others.length) out.set(out.size ? 'Outras' : 'Todas', others);
  return out;
}

/** Categoria de endpoint: primeiro segmento estável do caminho ("/clientes/{id}" → "Clientes"). */
export function endpointCategory(url: string): string {
  let path = url;
  try {
    path = new URL(url.replace(/\{[^}]+\}/g, 'x')).pathname;
  } catch {
    /* URL relativa */
  }
  const seg = path.split('/').filter((s) => s && !/^(api|v\d+|x|\d+)$/i.test(s))[0];
  return seg ? capital(decodeURIComponent(seg).replace(/[-_]+/g, ' ')) : 'Raiz';
}

/** Categoria de skill: pasta de origem (skills/<grupo>/<nome>/SKILL.md) ou prefixo do nome. */
export function skillCategory(skill: { key?: string; slug?: string; name: string; sourcePath?: string | null }): string | null {
  const parts = (skill.sourcePath ?? '').split('/').filter(Boolean);
  const idx = parts.lastIndexOf('SKILL.md');
  // .../<grupo>/<nome>/SKILL.md, desde que o grupo não seja a pasta "skills" genérica.
  if (idx >= 2) {
    const group = parts[idx - 2];
    if (group && !/^(skills|\.agents|\.claude|\.cursor-plugin)$/i.test(group)) return capital(group.replace(/[-_]+/g, ' '));
  }
  const first = words(skill.key ?? skill.slug ?? skill.name)[0];
  return first && first.length > 2 ? capital(first) : null;
}
