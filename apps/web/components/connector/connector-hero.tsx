import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONE = {
  default: 'bg-[var(--tile)]',
  warning: 'bg-[var(--warning-soft)]',
  danger: 'bg-[var(--danger-soft)]',
} as const;

/** Ficha do conector: logo, nome, uma frase e, à direita, o estado ou a próxima ação. */
export function ConnectorHero({ logo, name, facts, text, aside, tone = 'default', className }: {
  logo: ReactNode;
  name: string;
  facts?: ReactNode;
  text?: ReactNode;
  aside?: ReactNode;
  tone?: keyof typeof TONE;
  className?: string;
}) {
  return (
    <section aria-label="Conector" className={cn('flex shrink-0 flex-wrap items-center gap-4 rounded-[var(--radius-tile)] px-6 py-4 max-sm:px-4', TONE[tone], className)}>
      {logo}
      <div className="min-w-0 flex-[1_1_17rem]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <p className="display min-w-0 text-[28px] leading-8 text-[var(--title)] [overflow-wrap:anywhere] max-sm:text-[24px]">{name}</p>
          {facts && <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-[var(--muted)]">{facts}</div>}
        </div>
        {text && <div className="mt-1 max-w-[100ch] text-[14px] leading-5 text-[var(--text)] [overflow-wrap:anywhere]">{text}</div>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
    </section>
  );
}

/** Quadro branco do logo grande, nos dois temas. */
export const HERO_LOGO = 'size-14 rounded-xl bg-[var(--logo-tile)] text-[#22211F] p-3 [&_svg]:size-6';
