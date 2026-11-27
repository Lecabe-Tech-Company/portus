import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Marca do Plugway: um porto onde várias rotas chegam a um ponto só. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('h-7 w-7', className)}>
      <rect width="32" height="32" rx="9" fill="#6D5EF5" />
      <path d="M8 9.5c4.5 0 6 6.5 8 6.5M8 22.5c4.5 0 6-6.5 8-6.5M8 16h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".75" />
      <circle cx="21.5" cy="16" r="4" fill="#fff" />
      <circle cx="21.5" cy="16" r="1.6" fill="#6D5EF5" />
    </svg>
  );
}

export function Logo({ tone = 'dark', href = '/', className }: { tone?: 'dark' | 'light'; href?: string | null; className?: string }) {
  const content = (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className={cn('text-[17px] font-semibold tracking-[-0.02em]', tone === 'light' ? 'text-white' : 'text-[var(--title)]')}>
        Plugway
      </span>
    </span>
  );
  if (!href) return content;
  return (
    <Link href={href} className="rounded-md focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]">
      {content}
    </Link>
  );
}
