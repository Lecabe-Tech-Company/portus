const integer = new Intl.NumberFormat('pt-BR');
const oneDecimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

export const formatInteger = (value: number) => integer.format(value);
export const formatCompact = (value: number) => compact.format(value);
export const formatDuration = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${oneDecimal.format(ms / 1000)} s`);
export const formatPercent = (part: number, total: number) => (total ? `${oneDecimal.format((100 * part) / total)}%` : '0%');

export const plural = (count: number, one: string, many: string) => `${integer.format(count)} ${count === 1 ? one : many}`;
export const toolsLabel = (count: number) => plural(count, 'ferramenta', 'ferramentas');
