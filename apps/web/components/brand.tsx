import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Marca do Plugway: um porto onde várias rotas chegam a um ponto só (Deep Forest + Golden Hour). */
export function LogoMark({ tone = 'default', className }: { tone?: 'default' | 'sidebar'; className?: string }) {
  const bg = tone === 'sidebar' ? '#F4B13B' : '#0F3D3A';
  const stroke = tone === 'sidebar' ? '#0F3D3A' : '#F2E6D6';
  const dot = tone === 'sidebar' ? '#0F3D3A' : '#F4B13B';
  const inner = tone === 'sidebar' ? '#F4B13B' : '#0F3D3A';
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('h-7 w-7 shrink-0', className)}>
      <rect width="32" height="32" rx="8" fill={bg} />
      <path d="M8 9.5c4.5 0 6 6.5 8 6.5M8 22.5c4.5 0 6-6.5 8-6.5M8 16h8" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" fill="none" opacity=".88" />
      <circle cx="21.5" cy="16" r="4" fill={dot} />
      <circle cx="21.5" cy="16" r="1.5" fill={inner} />
    </svg>
  );
}

export function Logo({ tone = 'dark', href = '/', className }: { tone?: 'dark' | 'light'; href?: string | null; className?: string }) {
  const content = (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark tone={tone === 'light' ? 'sidebar' : 'default'} />
      <span className={cn('text-[16.5px] font-semibold tracking-[-0.02em]', tone === 'light' ? 'text-[#FAF7F2]' : 'text-[var(--title)]')}>
        Plugway
      </span>
    </span>
  );
  if (!href) return content;
  return (
    <Link href={href} className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]">
      {content}
    </Link>
  );
}
