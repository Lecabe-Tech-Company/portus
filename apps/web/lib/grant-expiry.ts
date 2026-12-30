const DAY = 86_400_000;

export type ExpiryMode = 'never' | '30' | '90' | '365' | 'date';

export const EXPIRY_OPTIONS: { value: ExpiryMode; label: string }[] = [
  { value: 'never', label: 'Não expira' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
  { value: '365', label: '1 ano' },
  { value: 'date', label: 'Escolher a data' },
];

export const isoDay = (date: Date | string | number) => new Date(date).toISOString().slice(0, 10);
export const inDays = (days: number) => new Date(Date.now() + days * DAY);

/** O servidor recebe dias ao criar e a data ao editar. Uma data escolhida vale até o fim do dia. */
export function expiryPayload(mode: ExpiryMode, day: string): { expiresAt: string | null; expiresInDays: number | null } {
  if (mode === 'never' || (mode === 'date' && !day)) return { expiresAt: null, expiresInDays: null };
  if (mode === 'date') {
    const end = new Date(`${day}T23:59:59.000Z`);
    return { expiresAt: end.toISOString(), expiresInDays: Math.max(1, Math.ceil((end.getTime() - Date.now()) / DAY)) };
  }
  return { expiresAt: inDays(Number(mode)).toISOString(), expiresInDays: Number(mode) };
}
