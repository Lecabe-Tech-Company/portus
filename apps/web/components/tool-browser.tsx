'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, Search } from 'lucide-react';
import { RiskBadge } from '@/components/grouped-picker';
import { Input } from '@/components/ui/input';
import { categorize, toolRisk } from '@/lib/categorize';
import type { Tool } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * UX-01: tools do conector em três painéis (categorias, lista compacta, detalhe), sem scroll de página.
 * Substitui a lista corrida de <details> que chegava a 1.400 px no Notion.
 */
export function ToolBrowser({ tools }: { tools: Tool[] }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => [...categorize(tools, (t) => t.name)], [tools]);
  const [group, setGroup] = useState<string>(() => groups[0]?.[0] ?? '');
  const [selectedName, setSelectedName] = useState<string | null>(null);
  // Celular: a lista e o detalhe se alternam (tocar numa tool abre o detalhe; "Voltar" retorna à lista).
  const [mobileDetail, setMobileDetail] = useState(false);
  const term = q.trim().toLowerCase();
  const list = term
    ? tools.filter((t) => `${t.name} ${t.description ?? ''}`.toLowerCase().includes(term))
    : groups.find(([g]) => g === group)?.[1] ?? groups[0]?.[1] ?? [];
  const selected = list.find((t) => t.name === selectedName) ?? list[0] ?? null;
  const props = Object.entries(selected?.inputSchema?.properties ?? {});
  const required = new Set(selected?.inputSchema?.required ?? []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="relative w-full shrink-0 sm:w-72">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
        <Input type="search" aria-label="Filtrar ferramentas" placeholder={`Filtrar ${tools.length} ferramentas…`} className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-2 md:grid-rows-1 md:grid-cols-[minmax(150px,200px)_minmax(220px,1fr)_minmax(260px,1.2fr)]">
        <label className="md:hidden">
          <span className="sr-only">Categoria</span>
          <select className="h-10 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]" value={term ? '' : group} onChange={(e) => { setQ(''); setGroup(e.target.value); setSelectedName(null); setMobileDetail(false); }}>
            {term && <option value="">Resultados da busca ({list.length})</option>}
            {groups.map(([g, items]) => <option key={g} value={g}>{g} ({items.length})</option>)}
          </select>
        </label>
        <nav aria-label="Categorias de ferramentas" className="relative hidden gap-1 md:flex md:flex-col md:overflow-y-auto md:overflow-x-hidden md:rounded-[var(--radius-control)] md:border md:border-[var(--border)] md:bg-[var(--surface)] md:p-1">
          {groups.map(([g, items]) => (
            <button
              key={g}
              type="button"
              aria-current={!term && g === group ? 'true' : undefined}
              onClick={() => { setQ(''); setGroup(g); setSelectedName(null); setMobileDetail(false); }}
              className={cn('flex shrink-0 items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] max-md:border max-md:border-[var(--border)]', !term && g === group ? 'bg-[var(--surface-warm)] font-semibold text-[var(--title)]' : 'text-[var(--text)] hover:bg-[var(--surface-muted)]')}
            >
              <span className="truncate">{g}</span>
              <span className="tabular-nums text-[11.5px] text-[var(--muted)]">{items.length}</span>
            </button>
          ))}
        </nav>

        <ul aria-label="Ferramentas" className={cn('relative min-h-0 divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]', mobileDetail && 'max-md:hidden')}>
          {list.length === 0 && <li className="p-4 text-[13px] text-[var(--muted)]">Nenhuma ferramenta encontrada com “{q}”.</li>}
          {list.map((t) => (
            <li key={t.name}>
              <button
                type="button"
                onClick={() => { setSelectedName(t.name); setMobileDetail(true); }}
                aria-current={selected?.name === t.name ? 'true' : undefined}
                className={cn('flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left', selected?.name === t.name ? 'bg-[var(--surface-warm)]' : 'hover:bg-[var(--surface-muted)]')}
                title={t.description}
              >
                <span className="code-block min-w-0 flex-1 [overflow-wrap:anywhere] text-[12.5px] leading-tight text-[var(--title)]">{t.name}</span>
                <RiskBadge risk={toolRisk(t.name, t.annotations?.readOnlyHint)} />
              </button>
            </li>
          ))}
        </ul>

        <section aria-label="Detalhe da ferramenta" className={cn('relative min-h-0 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-4 md:block', mobileDetail ? 'max-md:block' : 'max-md:hidden')}>
          <button type="button" onClick={() => setMobileDetail(false)} className="mb-3 inline-flex items-center gap-1 rounded text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline md:hidden">
            <ChevronLeft className="size-3.5" aria-hidden="true" /> Voltar à lista
          </button>
          {selected ? (
            <div className="grid gap-3 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="code-block text-[14px] font-semibold text-[var(--title)]">{selected.name}</span>
                <RiskBadge risk={toolRisk(selected.name, selected.annotations?.readOnlyHint)} />
              </div>
              {selected.description && <p className="whitespace-pre-wrap leading-5 text-[var(--text)]">{selected.description}</p>}
              <div>
                <p className="mb-1.5 font-semibold text-[var(--title)]">Parâmetros ({props.length})</p>
                {props.length === 0 ? <p className="text-[var(--muted)]">Sem parâmetros.</p> : (
                  <ul className="grid gap-1.5">
                    {props.map(([k, v]) => (
                      <li key={k}>
                        <span className="code-block font-medium text-[var(--title)]">{k}</span>
                        <span className="code-block text-[var(--muted)]"> {v.type ?? 'any'}</span>
                        {required.has(k) && <span className="ml-1.5 font-medium text-[var(--danger)]">obrigatório</span>}
                        {v.description && <span className="block text-[var(--muted)]">{v.description}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {selected.instructions && (
                <pre className="code-block whitespace-pre-wrap rounded-[var(--radius-control)] bg-[var(--surface-muted)] p-3 text-[11.5px] leading-5">{selected.instructions}</pre>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-[var(--muted)]">Selecione uma ferramenta.</p>
          )}
        </section>
      </div>
    </div>
  );
}
