const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type Period = '1h' | '24h' | '7d' | '30d';

/** O histórico guarda 30 dias. `steps` é o número de marcas no eixo do tempo. */
export const PERIODS: Record<Period, { label: string; text: string; ms: number; steps: number }> = {
  '1h': { label: '1 h', text: 'na última hora', ms: HOUR, steps: 6 },
  '24h': { label: '24 h', text: 'em 24 horas', ms: DAY, steps: 6 },
  '7d': { label: '7 dias', text: 'em 7 dias', ms: 7 * DAY, steps: 7 },
  '30d': { label: '30 dias', text: 'em 30 dias', ms: 30 * DAY, steps: 6 },
};

export const isPeriod = (value: string | null): value is Period => value !== null && value in PERIODS;

const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
const dayAndClock = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Marca do eixo: hora em janelas curtas, dia nas longas. */
export const axisLabel = (time: number, length: number) => (length <= 2 * DAY ? clock : day).format(time);

export const since = (time: number) => dayAndClock.format(time).replace(', ', ' às ');

/** Instante por extenso, com o dia só quando a janela passa de um. */
export const momentLabel = (time: number, length: number) => (length <= DAY ? clock : dayAndClock).format(time);
