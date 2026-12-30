/** Ordem importa: Edge e Opera também se dizem Chrome, e Chrome também se diz Safari. */
const BROWSERS: [RegExp, string][] = [[/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
const SYSTEMS: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Macintosh|Mac OS/, 'Mac'], [/Linux|X11/, 'Linux']];

const match = (list: [RegExp, string][], value: string) => list.find(([pattern]) => pattern.test(value))?.[1];

/** Nome curto do aparelho a partir do user agent. `mobile` escolhe o ícone. */
export function deviceName(userAgent: string | null) {
  const value = userAgent ?? '';
  const browser = match(BROWSERS, value);
  const system = match(SYSTEMS, value);
  const name = browser && system ? `${browser} no ${system}` : browser ?? system ?? (value.slice(0, 60) || 'Aparelho desconhecido');
  return { name, mobile: /iPhone|iPad|Android/.test(value) };
}
