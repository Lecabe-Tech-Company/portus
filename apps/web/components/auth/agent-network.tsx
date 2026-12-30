import { Plug } from 'lucide-react';
import { cn } from '@/lib/utils';
import styles from './agent-network.module.css';

const AGENTS = ['Claude', 'Codex', 'Cursor'];

/** Todos estão entre os conectores oficiais do catálogo. */
const SYSTEMS = [
  { name: 'GitHub', logo: '/logos/github.svg' },
  { name: 'Notion', logo: '/logos/notion.svg' },
  { name: 'Slack', logo: '/logos/slack.svg' },
  { name: 'Linear', logo: '/logos/linear.svg' },
  { name: 'Google Agenda', logo: '/logos/google-calendar.svg' },
];

/** Fios de uma coluna de itens até o centro. O SVG estica para caber; o traço mantém a espessura. */
function Wires({ count, side }: { count: number; side: 'agents' | 'systems' }) {
  const paths = Array.from({ length: count }, (_, i) => {
    const y = (100 * (i + 0.5)) / count;
    return side === 'agents' ? `M0 ${y} C50 ${y} 50 50 100 50` : `M0 50 C50 50 50 ${y} 100 ${y}`;
  });
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={styles.wires}>
      {paths.map((d) => <path key={d} d={d} className={styles.wire} vectorEffect="non-scaling-stroke" />)}
      {paths.map((d, i) => (
        <path key={d} d={d} data-side={side} className={styles.pulse} vectorEffect="non-scaling-stroke" style={{ animationDelay: `${-0.7 * i}s` }} />
      ))}
    </svg>
  );
}

/** Agentes de um lado, sistemas do outro, tudo passando pelo Plugway. Ilustração: some para leitor de tela. */
export function AgentNetwork({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('grid grid-cols-[88px_minmax(24px,1fr)_72px_minmax(24px,1fr)_48px] sm:grid-cols-[112px_minmax(24px,1fr)_88px_minmax(24px,1fr)_56px]', className)}>
      <ul className="flex flex-col justify-around">
        {AGENTS.map((name) => (
          <li key={name} className="grid h-10 place-items-center rounded-[var(--radius-card)] bg-white/10 text-[14px] font-[475] text-[#F4F1EC]">{name}</li>
        ))}
      </ul>
      <Wires count={AGENTS.length} side="agents" />
      <span className="grid size-[72px] place-items-center self-center rounded-3xl bg-[var(--copper)] text-[var(--graphite)] sm:size-[88px]">
        <Plug className="size-10 sm:size-12" strokeWidth={1.75} />
      </span>
      <Wires count={SYSTEMS.length} side="systems" />
      <ul className="flex flex-col justify-around">
        {SYSTEMS.map((system) => (
          <li key={system.name} className="grid size-12 place-items-center rounded-[14px] bg-white sm:size-14">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={system.logo} alt="" width={24} height={24} className="size-6 object-contain" />
          </li>
        ))}
      </ul>
    </div>
  );
}
