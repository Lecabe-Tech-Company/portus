/** Tamanho da peça no mosaico de 4 colunas: diz a importância do conector. */
export type TileSize = 'full' | 'large' | 'wide' | 'small';

const COLUMNS = 4;
const AREA: Record<TileSize, number> = { full: 4, large: 4, wide: 2, small: 1 };
/** Blocos de quatro peças que enchem duas linhas. Alternar evita que o catálogo pareça uma tabela. */
const BLOCKS: TileSize[][] = [
  ['small', 'small', 'large', 'wide'],
  ['wide', 'large', 'small', 'small'],
  ['large', 'wide', 'small', 'small'],
];
const TAILS: Record<number, TileSize[]> = { 1: ['full'], 2: ['wide', 'wide'], 3: ['wide', 'small', 'small'] };

const areaOf = (sizes: TileSize[]) => sizes.reduce((sum, size) => sum + AREA[size], 0);
/** Quanto falta para fechar a última linha. A peça grande ocupa duas, então pede oito casas. */
const missing = (sizes: TileSize[]) => {
  const used = areaOf(sizes);
  return sizes.includes('large') && used < 2 * COLUMNS ? 2 * COLUMNS - used : (COLUMNS - (used % COLUMNS)) % COLUMNS;
};

/**
 * Instalados: o mais usado é grande; quem tem problema e o quinto mais usado são largos.
 * As últimas peças pequenas alargam até fechar a linha. O(n log n).
 */
export function installedSizes(items: readonly { calls: number; attention: boolean }[]): TileSize[] {
  const calls = items.map((item) => item.calls).filter(Boolean).sort((a, b) => b - a);
  const most = calls[0] ?? Infinity;
  const busy = calls[Math.ceil(calls.length / 5) - 1] ?? Infinity;
  let hasLarge = false;
  return items.map((item) => {
    if (item.calls === most && !hasLarge) {
      hasLarge = true;
      return 'large';
    }
    return item.attention || item.calls >= busy ? 'wide' : 'small';
  });
}

/** Alarga as últimas peças pequenas até não sobrar buraco no fim do mosaico. */
export function closeRow(sizes: TileSize[]): TileSize[] {
  if (sizes.length === 1) return ['full'];
  if (sizes.length === 2 && sizes.includes('large')) return ['large', 'large'];
  const closed = [...sizes];
  let gap = missing(closed);
  for (let at = closed.length - 1; at >= 0 && gap > 0; at -= 1) {
    if (closed[at] !== 'small') continue;
    closed[at] = 'wide';
    gap -= 1;
  }
  return closed;
}

/** Catálogo depois dos instalados: primeiro completa a linha deles, depois segue em blocos cheios. O(n). */
export function catalogSizes(installed: TileSize[], count: number): TileSize[] {
  const gap = installed.length ? Math.min(missing(installed), count) : 0;
  const sizes: TileSize[] = Array(gap).fill('small');
  for (let at = gap, block = 0; at < count; at += COLUMNS, block += 1) {
    sizes.push(...(TAILS[count - at] ?? BLOCKS[block % BLOCKS.length]));
  }
  return sizes;
}
