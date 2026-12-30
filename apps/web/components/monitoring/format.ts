import type { CallLog, InstallationSummary } from '@/lib/types';

const number = new Intl.NumberFormat('pt-BR');
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });

export const formatNumber = (value: number) => number.format(value);
export const formatCompact = (value: number) => compact.format(value);
export const formatPercent = (value: number) => percent.format(value);

export const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

export function formatDuration(ms: number) {
  return ms < 1000 ? `${formatNumber(ms)} ms` : `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const [value, unit] = bytes < 1048576 ? [bytes / 1024, 'KB'] : [bytes / 1048576, 'MB'];
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unit}`;
}

/** Registro antigo não tem contagem: estima pelo tamanho (cerca de 4 bytes por token) e marca com "~". */
export function formatTokens(count: number | null, bytes: number) {
  return count === null || count === undefined ? `~${formatNumber(Math.ceil(bytes / 4))}` : formatNumber(count);
}

export function callTokens(call: CallLog) {
  const estimated = call.inputTokens == null || call.outputTokens == null;
  const total = (call.inputTokens ?? Math.ceil(call.requestBytes / 4)) + (call.outputTokens ?? Math.ceil(call.responseBytes / 4));
  return `${estimated ? '~' : ''}${formatNumber(total)}`;
}

/** O registro guarda o identificador do conector; "*" é a descoberta feita no próprio Plugway. */
const OWN_NAMES: Record<string, string> = { '*': 'Plugway', plugway: 'Plugway', 'plugway-skills': 'Skills do Plugway' };

export type ConnectorIndex = Map<string, InstallationSummary>;

export const indexConnectors = (installations: InstallationSummary[] = []): ConnectorIndex =>
  new Map(installations.map((installation) => [installation.slug, installation]));

export const connectorName = (mcp: string, index: ConnectorIndex) => index.get(mcp)?.name ?? OWN_NAMES[mcp] ?? mcp;

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
