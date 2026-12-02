'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';

export type SkillOption = {
  id: string;
  name: string;
  description: string;
  packageName?: string;
  packageId?: string;
  key?: string;
  slug?: string;
  sourcePath?: string | null;
  dependencies: string[];
};

export function SkillPicker({ items, selected, onChange, legend = 'Skills liberadas', selectAllRevision = false }: {
  items: SkillOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  legend?: string;
  selectAllRevision?: boolean;
}) {
  const scopeDescription = useId();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const query = filter.trim().toLocaleLowerCase('pt-BR');
  const visible = items.filter(s => [s.name, s.packageName, s.sourcePath].join(' ').toLocaleLowerCase('pt-BR').includes(query));
  const selectedIds = new Set(selected);
  const paths = new Map(items.map(s => [(s.packageId ?? '') + '/' + (s.key ?? s.slug), s.sourcePath]));
  const visibleIds = new Set(visible.map(s => s.id));
  const lastPage = Math.max(0, Math.ceil(visible.length / 10) - 1);
  const currentPage = Math.min(page, lastPage);
  const selectedCount = items.filter(s => selectedIds.has(s.id)).length;
  const partiallySelected = selectedCount > 0 && selectedCount < items.length;
  const allSelected = visible.length > 0 && visible.every(s => selectedIds.has(s.id));
  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 font-semibold text-[var(--title)]">{legend} <span className="ml-2 text-sm font-normal tabular text-[var(--muted)]">{selected.length} de {items.length} selecionadas</span></legend>
      {items.length === 0 && <p className="text-sm text-[var(--muted)]">Nenhuma skill disponível para seleção.</p>}
      {selectAllRevision && items.length > 0 && <div className="mb-3">
        <label className="inline-flex cursor-pointer items-center gap-3 py-1.5 text-sm font-medium">
          <Checkbox checked={partiallySelected ? 'indeterminate' : selectedCount === items.length}
            aria-describedby={scopeDescription} onCheckedChange={checked => onChange(checked ? items.map(s => s.id) : [])} />
          Selecionar todas
        </label>
        <p id={scopeDescription} className="text-sm text-[var(--muted)]">{items.length === 1 ? 'Seleciona a única skill desta revisão.' : `Inclui as ${items.length} skills da revisão, inclusive fora da página e do filtro.`}</p>
      </div>}
      {items.length > 1 && <div className="mb-2 flex flex-wrap items-center gap-3">
        <Input type="search" className="max-w-xs" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }} aria-label="Filtrar skills por nome, pacote ou caminho" placeholder="Filtrar por nome, pacote ou caminho" />
        {(!selectAllRevision || query) && <Button type="button" variant="outline" disabled={!visible.length} onClick={() => onChange(allSelected ? selected.filter(id => !visibleIds.has(id)) : Array.from(new Set([...selected, ...visibleIds])))}>
          {allSelected ? 'Desmarcar' : 'Selecionar'} do filtro ({visible.length})
        </Button>}
      </div>}
      {items.length > 0 && !visible.length && <p role="status" className="text-sm">Nenhuma skill corresponde ao filtro.</p>}
      <div className="divide-y divide-[var(--border)]">
        {visible.slice(currentPage * 10, (currentPage + 1) * 10).map(skill => (
          <label key={skill.id} className="flex cursor-pointer items-start gap-3 py-3">
            <Checkbox checked={selectedIds.has(skill.id)} className="mt-1"
              onCheckedChange={enabled => onChange(enabled ? [...selected, skill.id] : selected.filter(id => id !== skill.id))} />
            <span className="min-w-0 break-words text-sm">
              <span className="font-medium">{skill.name}</span>
              {skill.packageName && <span className="ml-2 text-[var(--muted)]">{skill.packageName}</span>}
              {skill.sourcePath && <span className="block break-all font-mono text-xs text-[var(--muted)]">{skill.sourcePath}</span>}
              <span className="block text-[var(--muted)]">{skill.description}</span>
              {skill.dependencies.length > 0 && <span className="block">Também requer {skill.dependencies.map(key =>
                key.includes('@') ? paths.get((skill.packageId ?? '') + '/' + key) ?? key : key,
              ).join(', ')}</span>}
            </span>
          </label>
        ))}
      </div>
      {lastPage > 0 && <nav aria-label="Páginas de skills" className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <Button type="button" variant="outline" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Anterior</Button>
        <span role="status">Página {currentPage + 1} de {lastPage + 1}</span>
        <Button type="button" variant="outline" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Próxima</Button>
      </nav>}
    </fieldset>
  );
}
