'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Eye, PencilLine, Trash2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { toolRisk, type Risk } from '@/lib/categorize';
import type { Tool } from '@/lib/types';
import { formatInteger, formatPercent } from './format';
import type { ConnectorAccess } from './use-connector-access';
import type { ToolUsage } from './use-connector-usage';

/** Quantas conexões cabem no painel sem barra de rolagem; as outras ficam na aba Acesso. */
const VISIBLE_GRANTS = 4;
const LONG_TEXT = 160;

const RISK: Record<Risk, { icon: LucideIcon; label: string }> = {
  read: { icon: Eye, label: 'Só lê dados' },
  write: { icon: PencilLine, label: 'Pode alterar dados' },
  delete: { icon: Trash2, label: 'Pode excluir dados' },
};

/** Título de um trecho do painel, com a ação curta na mesma linha para o painel caber sem rolagem. */
function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-6 flex min-h-6 items-center justify-between gap-4 [@media(max-height:767px)]:mt-4">
      <h3 className="min-w-0 text-[13px] font-semibold leading-5 text-[var(--title)]">{children}</h3>
      {action}
    </div>
  );
}

const LINK = 'h-6 shrink-0 px-0 text-[13px] max-lg:h-10';

/** Ferramenta escolhida: uso, quem pode usar e parâmetros. O texto completo só aparece a pedido. */
export function ToolDetail({ tool, usage, total, showUse, access, onOpenAccess }: {
  tool: Tool;
  usage: ToolUsage | undefined;
  total: number;
  showUse: boolean;
  access: ConnectorAccess;
  onOpenAccess: () => void;
}) {
  const [full, setFull] = useState(false);
  const { calls, errors } = usage ?? { calls: 0, errors: 0 };
  const risk = RISK[toolRisk(tool.name, tool.annotations?.readOnlyHint)];
  const description = tool.description?.trim() ?? '';
  const hasMore = description.length > LONG_TEXT || Boolean(tool.instructions) || Object.values(tool.inputSchema?.properties ?? {}).some((param) => param.description);

  return (
    <div className="text-[13px] leading-5">
      <h2 className="font-mono text-[16px] font-semibold leading-6 text-[var(--title)] [font-stretch:100%] [overflow-wrap:anywhere]">{tool.name}</h2>
      {description && <p className={full ? 'mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]' : 'mt-1 line-clamp-2 [overflow-wrap:anywhere]'}>{description}</p>}
      <p className="mt-1 flex items-center gap-1 text-[var(--muted)]"><risk.icon className="size-3.5 shrink-0" aria-hidden="true" /> {risk.label}</p>

      {showUse && (
        <dl className="mt-4 grid grid-cols-3 gap-4">
          <Fact label="Chamadas" value={formatInteger(calls)} />
          <Fact label="Com erro" value={calls ? formatPercent(errors, calls) : '–'} />
          <Fact label="Do total" value={formatPercent(calls, total)} />
        </dl>
      )}

      <ToolGrants tool={tool.name} access={access} onOpenAccess={onOpenAccess} />
      <ToolParams tool={tool} full={full} onToggle={hasMore ? () => setFull(!full) : undefined} />
      {full && tool.instructions && <pre className="code-block mt-4 whitespace-pre-wrap rounded-[var(--radius-control)] bg-[var(--background)] p-3 [overflow-wrap:anywhere]">{tool.instructions}</pre>}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[var(--muted)]">{label}</dt>
      <dd className="display tabular text-[20px] leading-6 text-[var(--title)]">{value}</dd>
    </div>
  );
}

function ToolGrants({ tool, access, onOpenAccess }: { tool: string; access: ConnectorAccess; onOpenAccess: () => void }) {
  const { grants, loading, error } = access;
  return (
    <>
      <Heading action={grants.length > VISIBLE_GRANTS && <Button type="button" variant="link" size="sm" className={LINK} onClick={onOpenAccess}>Ver as {grants.length} conexões</Button>}>Quem pode usar</Heading>
      {loading && <Skeleton className="mt-1 h-16" />}
      {error && <p className="mt-1 text-[var(--danger)]">Não foi possível carregar as conexões.</p>}
      {!loading && !error && grants.length === 0 && (
        <p className="mt-1 text-[var(--muted)]">Nenhum agente conectado. <Link href="/credentials/new" className="font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline">Conectar um agente</Link></p>
      )}
      <ul className="mt-1 grid grid-cols-2 gap-x-6 max-[420px]:grid-cols-1">
        {grants.slice(0, VISIBLE_GRANTS).map((grant) => (
          <li key={grant.id} className="flex min-h-8 min-w-0 items-center justify-between gap-2 border-t border-[var(--selected)] text-[var(--title)] max-lg:min-h-12">
            <span className="min-w-0 truncate" title={grant.name}>{grant.name}</span>
            <Switch
              aria-label={`${grant.name} pode usar ${tool}`}
              checked={access.canUse(grant, tool)}
              disabled={access.isSaving(grant.id)}
              onCheckedChange={(on) => access.setTool(grant.id, tool, on)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

const typeName = (type: unknown) => (Array.isArray(type) ? type.join(' ou ') : typeof type === 'string' ? type : 'qualquer');

function ToolParams({ tool, full, onToggle }: { tool: Tool; full: boolean; onToggle?: () => void }) {
  const params = Object.entries(tool.inputSchema?.properties ?? {});
  const required = new Set(tool.inputSchema?.required ?? []);
  return (
    <>
      <Heading action={onToggle && <Button type="button" variant="link" size="sm" className={LINK} aria-expanded={full} onClick={onToggle}>{full ? 'Mostrar menos' : 'Ver descrições'}</Button>}>
        Parâmetros{required.size > 0 && params.length > 0 && ' (* obrigatório)'}
      </Heading>
      {params.length === 0 && <p className="mt-1 text-[var(--muted)]">Não recebe parâmetros.</p>}
      <ul className={full ? 'mt-1 grid gap-2' : 'mt-1 flex flex-wrap gap-x-4 gap-y-1'}>
        {params.map(([name, param]) => (
          <li key={name} className="min-w-0 [overflow-wrap:anywhere]" title={full ? undefined : `${typeName(param.type)}${required.has(name) ? ', obrigatório' : ''}`}>
            <span className="font-mono text-[var(--title)]">{name}{required.has(name) && '*'}</span>
            {full && <span className="text-[var(--muted)]"> {typeName(param.type)}</span>}
            {full && param.description && <span className="block text-[var(--muted)]">{param.description}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
