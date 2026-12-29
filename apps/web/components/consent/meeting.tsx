import { Fragment } from 'react';
import { Bot, Check, Lock, X } from 'lucide-react';
import { LogoMark } from '@/components/brand';
import { cn } from '@/lib/utils';

export type Outcome = 'asking' | 'approved' | 'denied';

/**
 * O nome do agente é escrito por quem pede o acesso. A marca só aparece quando o endereço de retorno,
 * que o servidor confere, é da própria empresa.
 */
const KNOWN_HOSTS: Record<string, string> = {
  'claude.ai': '/platforms/claude.svg',
  'claude.com': '/platforms/claude.svg',
};

const WIRE = {
  asking: { icon: Lock, line: 'bg-[repeating-linear-gradient(90deg,var(--border-strong)_0_8px,transparent_8px_16px)]', knot: 'border-2 border-[var(--border-strong)] bg-[var(--background)] text-[var(--title)]' },
  approved: { icon: Check, line: 'bg-[var(--positive)]', knot: 'bg-[var(--supporting)] text-[var(--on-supporting)]' },
  denied: { icon: X, line: 'bg-[linear-gradient(90deg,var(--danger)_0_24%,transparent_24%_76%,var(--danger)_76%)]', knot: 'border-2 border-[var(--danger)] bg-[var(--background)] text-[var(--danger)]' },
};

const SIDE = 'flex min-h-36 min-w-0 flex-col justify-between gap-3 rounded-3xl p-3 sm:min-h-[160px] sm:p-6';
const NAME = 'display line-clamp-2 text-[18px] leading-6 [overflow-wrap:anywhere] sm:text-[28px] sm:leading-8';
const MARK = 'grid size-12 shrink-0 place-items-center rounded-2xl sm:size-12';

/** Endereço longo quebra depois de ponto, arroba ou hífen, e não no meio de uma palavra. */
function Address({ value }: { value: string }) {
  return (
    <span className="block text-[12px] leading-4 [overflow-wrap:anywhere] sm:text-[13px] sm:leading-5">
      {value.split(/(?<=[@.-])/).map((part, index) => <Fragment key={index}>{part}<wbr /></Fragment>)}
    </span>
  );
}

/** O agente de um lado, a pessoa do outro, e o cadeado no meio mostrando em que pé está o pedido. */
export function Meeting({ clientName, redirectHost, email, outcome }: { clientName: string; redirectHost: string; email: string; outcome: Outcome }) {
  const logo = KNOWN_HOSTS[redirectHost];
  const { icon: WireIcon, line, knot } = WIRE[outcome];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_32px_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_160px_minmax(0,1fr)]">
      <div className={cn(SIDE, 'bg-[#F0D9CC] text-[var(--graphite)]')}>
        <span className={cn(MARK, 'bg-[#FAF9F5]')} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" width={32} height={32} className="size-8" /> : <Bot className="size-7" strokeWidth={1.75} />}
        </span>
        <span className="min-w-0">
          <span className={NAME}>{clientName}</span>
          <Address value={redirectHost} />
        </span>
      </div>
      <div aria-hidden="true" className={cn('relative -mx-1 h-1 self-center transition-colors duration-300', line)}>
        <span className={cn('absolute left-1/2 top-1/2 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[10px] sm:size-12 sm:rounded-2xl', knot)}>
          <WireIcon className="size-4 sm:size-6" strokeWidth={1.75} />
        </span>
      </div>
      <div className={cn(SIDE, 'items-end bg-[var(--graphite)] text-right text-[#F4F1EC] [[data-theme=dark]_&]:bg-[var(--tile-strong)]')}>
        <span className={cn(MARK, 'bg-white/10')}><LogoMark /></span>
        <span className="min-w-0 max-w-full">
          <span className={NAME}>Você</span>
          <Address value={email} />
        </span>
      </div>
    </div>
  );
}
