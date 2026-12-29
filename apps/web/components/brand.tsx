import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Marca do Plugway: várias rotas chegam a um ponto só. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8 shrink-0', className)}>
      <rect width="32" height="32" rx="8" fill="var(--copper)" />
      <path d="M8 9.5c4.5 0 6 6.5 8 6.5M8 22.5c4.5 0 6-6.5 8-6.5M8 16h8" stroke="var(--graphite)" strokeWidth="2.1" strokeLinecap="round" fill="none" />
      <circle cx="21.5" cy="16" r="4" fill="var(--graphite)" />
      <circle cx="21.5" cy="16" r="1.5" fill="var(--copper)" />
    </svg>
  );
}

/** `tone="light"` é para fundo em grafite; `compact` mostra só o símbolo. */
export function Logo({ tone = 'dark', href = '/', compact = false, className }: { tone?: 'dark' | 'light'; href?: string | null; compact?: boolean; className?: string }) {
  const content = (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className={cn('display text-[18px] leading-6 transition-opacity', tone === 'light' ? 'text-[var(--copper)]' : 'text-[var(--wordmark)]', compact && 'opacity-0')}>
        Plugway
      </span>
    </span>
  );
  if (!href) return content;
  return <Link href={href} className="rounded-[var(--radius-control)]">{content}</Link>;
}
