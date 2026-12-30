import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { Guide } from '@/lib/guides';

/** Linha de guia: nome, o que ela entrega e a seta. */
export function GuideLine({ guide, title = guide.short, text = guide.lead }: { guide: Guide; title?: string; text?: string }) {
  return (
    <Link href={`/guides/${guide.slug}`} className="flex min-h-16 items-center gap-4 border-t border-[var(--border)] px-3 py-2 hover:bg-[var(--surface-hover)]">
      <span className="min-w-0 flex-1"><strong className="block text-[16px] font-semibold leading-6 text-[var(--title)]">{title}</strong><span className="block text-[14px] leading-5 text-[var(--muted)]">{text}</span></span>
      <ChevronRight className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
    </Link>
  );
}

/** Sistema com inicial no lugar do logo: as marcas são de cada empresa. */
export function SystemTile({ guide }: { guide: Guide }) {
  return (
    <Link href={`/guides/${guide.slug}`} className="flex h-full items-center gap-4 rounded-[var(--radius-card)] bg-[var(--tile)] p-3 hover:bg-[var(--surface-hover)]">
      <span aria-hidden="true" className="display grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] bg-[var(--logo-tile)] text-[16px] text-[#22211F]">{guide.brand?.[0]}</span>
      <span className="min-w-0 flex-1"><strong className="block font-semibold leading-6 text-[var(--title)]">{guide.short}</strong><span className="block text-[13px] leading-5 text-[var(--muted)]">{guide.lead}</span></span>
      <ChevronRight className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
    </Link>
  );
}
