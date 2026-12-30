export interface Placed<T> {
  item: T;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Divide a área em peças proporcionais ao valor, cortando sempre o lado maior. Recebe os itens do maior para o menor.
 * `ratio` é a largura da área dividida pela altura. O(n log n) no caso comum.
 */
export function treemap<T>(items: T[], valueOf: (item: T) => number, ratio: number, box: Box = { left: 0, top: 0, width: 100, height: 100 }): Placed<T>[] {
  if (!items.length) return [];
  if (items.length === 1) return [{ item: items[0], ...box }];
  const total = items.reduce((sum, item) => sum + valueOf(item), 0) || 1;
  let cut = 1;
  let first = valueOf(items[0]);
  while (cut < items.length - 1 && first + valueOf(items[cut]) / 2 < total / 2) first += valueOf(items[cut++]);
  const share = first / total;
  const { left, top, width, height } = box;
  const [one, two] = width * ratio > height
    ? [{ ...box, width: width * share }, { ...box, left: left + width * share, width: width * (1 - share) }]
    : [{ ...box, height: height * share }, { ...box, top: top + height * share, height: height * (1 - share) }];
  return [...treemap(items.slice(0, cut), valueOf, ratio, one), ...treemap(items.slice(cut), valueOf, ratio, two)];
}
