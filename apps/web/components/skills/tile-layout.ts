/** Tamanho de cada peça da vitrine numa grade de 12 colunas. */
export type TileSize = 'large' | 'wide' | 'medium' | 'mini' | 'full' | 'half' | 'third' | 'equal';

const BLOCK: TileSize[] = ['large', 'wide', 'medium', 'mini'];
const FEATURED = BLOCK.length;
/** Com mais do que isso, só as quatro primeiras ganham destaque. */
const FEW = 8;

/** Blocos de quatro peças; a sobra de uma a três divide a última linha por igual. */
export function tileSize(index: number, count: number): TileSize {
  if (count > FEW) return index < FEATURED ? BLOCK[index] : 'equal';
  const rest = count % FEATURED;
  if (index < count - rest) return BLOCK[index % FEATURED];
  return rest === 1 ? 'full' : rest === 2 ? 'half' : 'third';
}

// Líquen em quatro tons. A mistura parte de um claro fixo: a peça é igual nos dois temas, como a cor da marca.
const tone = (share: number) => `color-mix(in srgb, var(--lichen) ${share}%, #F6F3EE)`;

export const TILE_STYLE: Record<TileSize, { grid: string; title: string; background: string; dark?: boolean }> = {
  large: { grid: 'lg:col-span-7 lg:row-span-2 lg:p-8', title: 'max-w-[480px] text-[clamp(24px,9cqi,48px)] leading-none', background: 'var(--lichen)' },
  wide: { grid: 'lg:col-span-5', title: 'text-[clamp(18px,6cqi,24px)] leading-tight', background: tone(72) },
  medium: { grid: 'max-lg:col-span-1 lg:col-span-3 lg:max-xl:p-4', title: 'text-[clamp(14px,11cqi,20px)] leading-tight', background: tone(44) },
  mini: { grid: 'max-lg:col-span-1 lg:col-span-2 lg:p-4', title: 'text-[clamp(13px,13cqi,16px)] leading-tight', background: '#4B5A2A', dark: true },
  full: { grid: 'lg:col-span-12', title: 'text-[clamp(18px,6cqi,24px)] leading-tight', background: tone(72) },
  half: { grid: 'lg:col-span-6', title: 'text-[clamp(18px,6cqi,24px)] leading-tight', background: tone(72) },
  third: { grid: 'lg:col-span-4', title: 'text-[clamp(16px,7cqi,20px)] leading-tight', background: tone(44) },
  equal: { grid: 'max-lg:col-span-1 lg:col-span-3 2xl:col-span-2 lg:p-4', title: 'text-[clamp(13px,8cqi,16px)] leading-tight', background: tone(40) },
};
