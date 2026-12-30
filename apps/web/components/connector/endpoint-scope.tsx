'use client';

import { useState } from 'react';
import Link from 'next/link';
import { HttpMethodBadge } from '@/components/status';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { RestEndpointSummary } from '@/lib/types';
import { formatInteger } from './format';

const SEARCH_FROM = 10;

/** Endpoints das APIs que o conector nativo entrega aos agentes. `null` libera todos os ativos, inclusive os próximos. */
export function EndpointScope({ value, onChange }: { value: string[] | null; onChange: (value: string[] | null) => void }) {
  const { data, error, reload } = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const [query, setQuery] = useState('');
  if (error) return <p role="alert" className="text-[13px] text-[var(--danger)]">{error} <button type="button" className="underline" onClick={reload}>Tentar de novo</button></p>;
  if (!data) return <Skeleton className="h-10" />;

  const selected = new Set(value);
  const term = query.trim().toLocaleLowerCase('pt-BR');
  const listed = term ? data.filter((endpoint) => `${endpoint.name} ${endpoint.slug} ${endpoint.service?.name ?? ''}`.toLocaleLowerCase('pt-BR').includes(term)) : data;
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onChange([...next]);
  };

  return (
    <div className="grid gap-2 text-[13px] leading-5">
      <label className="flex min-h-8 items-center gap-2 font-[475] text-[var(--title)] max-lg:min-h-10">
        <Checkbox checked={value === null} onCheckedChange={(all) => onChange(all ? null : [])} />
        Liberar todos os endpoints ativos ({formatInteger(data.filter((endpoint) => endpoint.enabled).length)})
      </label>
      {value !== null && data.length === 0 && (
        <p className="text-[var(--muted)]">Nenhum endpoint cadastrado. <Link href="/endpoints" className="font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline">Abrir APIs</Link></p>
      )}
      {value !== null && data.length > 0 && (
        <>
          <p role="status" className="text-[var(--muted)]">{selected.size ? `${formatInteger(selected.size)} de ${formatInteger(data.length)} escolhidos` : 'Escolha ao menos um endpoint.'}</p>
          {data.length > SEARCH_FROM && <SearchField label="Buscar endpoint ou API" value={query} onChange={setQuery} />}
          <ul className="max-h-72 overflow-y-auto [scrollbar-width:thin]">
            {listed.map((endpoint) => (
              <li key={endpoint.id} className="border-t border-[var(--selected)] first:border-t-0">
                <label className="flex min-h-10 items-center gap-3 py-1">
                  <Checkbox checked={selected.has(endpoint.id)} onCheckedChange={(on) => toggle(endpoint.id, on === true)} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[var(--title)] [overflow-wrap:anywhere]">{endpoint.name}{!endpoint.enabled && <span className="text-[var(--muted)]"> (desativado)</span>}</span>
                    <span className="block text-[var(--muted)] [overflow-wrap:anywhere]">{endpoint.service?.name ?? endpoint.slug}</span>
                  </span>
                  <HttpMethodBadge method={endpoint.method} />
                </label>
              </li>
            ))}
          </ul>
          {listed.length === 0 && <p className="text-[var(--muted)]">Nenhum endpoint com “{query.trim()}”.</p>}
        </>
      )}
    </div>
  );
}
