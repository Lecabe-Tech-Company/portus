import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { CallView } from '@/components/connector/connector-calls';
import type { ToolView } from '@/components/tool-browser';
import { Button } from '@/components/ui/button';
import { Segment } from '@/components/ui/segment';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

export type ConnectorTab = 'tools' | 'access' | 'calls' | 'config' | 'guide';

const CALL_VIEWS = [{ value: 'all', label: 'Todas' }, { value: 'failed', label: 'Com erro' }] as const;

/** Abas da página do conector e, à direita, o recorte da aba aberta. */
export function ConnectorTabBar({ tab, installationId, tools, connections, idle, hasGuide, toolView, onToolView, callView, onCallView, className }: {
  tab: ConnectorTab;
  installationId: string;
  tools: number;
  connections: number;
  /** Ferramentas sem chamada na semana; undefined enquanto o uso carrega. */
  idle: number | undefined;
  hasGuide: boolean;
  toolView: ToolView;
  onToolView: (view: ToolView) => void;
  callView: CallView;
  onCallView: (view: CallView) => void;
  className?: string;
}) {
  const triggers: [ConnectorTab, string, number?][] = [
    ['tools', 'Ferramentas', tools],
    ['access', 'Acesso', connections],
    ['calls', 'Chamadas'],
    ['config', 'Configuração'],
    ...(hasGuide ? [['guide', 'Guia'] as [ConnectorTab, string]] : []),
  ];
  return (
    <div className={cn('mb-4 mt-2 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 lg:border-b lg:border-[var(--border-field)]', className)}>
      <TabsList aria-label="Seções do conector" className="w-auto min-w-0 flex-[1_1_26rem] lg:border-b-0">
        {triggers.map(([value, label, count]) => (
          <TabsTrigger key={value} value={value}>
            {label}{Boolean(count) && <span className="tabular text-[13px] font-normal text-[var(--muted)]">{count}</span>}
          </TabsTrigger>
        ))}
      </TabsList>
      {tab === 'tools' && idle !== undefined && tools > 0 && (
        <Segment
          label="Filtrar ferramentas"
          value={toolView}
          onChange={onToolView}
          options={[{ value: 'all', label: 'Todas' }, { value: 'used', label: 'Em uso' }, { value: 'idle', label: `Sem uso (${idle})` }]}
        />
      )}
      {tab === 'calls' && (
        <div className="flex flex-wrap items-center gap-2 max-lg:w-full max-lg:flex-row-reverse max-lg:justify-between">
          <Button asChild variant="ghost" className="max-lg:h-10 max-lg:px-0"><Link href={`/logs?installationId=${installationId}`}>Abrir em Monitoramento <ArrowUpRight /></Link></Button>
          <Segment label="Filtrar chamadas" value={callView} onChange={onCallView} options={CALL_VIEWS} />
        </div>
      )}
    </div>
  );
}
