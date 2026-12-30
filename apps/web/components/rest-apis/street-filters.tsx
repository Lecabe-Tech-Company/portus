import { SearchSelect } from '@/components/ui/search-select';
import { Segment } from '@/components/ui/segment';
import type { StreetRow } from './model';

/** `all`, `draft` ou um método HTTP. */
export type StreetFilter = string;

const countBy = (rows: StreetRow[], keyOf: (row: StreetRow) => string) => {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
};

export const isDraft = (row: StreetRow) => [...row.cells.values()].some((endpoint) => !endpoint.enabled);

/** Recortes de uma API grande: método, rascunhos e categoria pelo caminho. */
export function StreetFilters({ rows, filter, onFilter, category, onCategory }: {
  rows: StreetRow[];
  filter: StreetFilter;
  onFilter: (value: StreetFilter) => void;
  category: string;
  onCategory: (value: string) => void;
}) {
  const methods = countBy(rows, (row) => row.method);
  const categories = countBy(rows, (row) => row.category);
  const drafts = rows.filter(isDraft).length;
  const options = [
    { value: 'all', label: 'Todos', count: rows.length },
    ...(methods.length > 1 ? methods.map(([value, count]) => ({ value, label: value, count })) : []),
    ...(drafts ? [{ value: 'draft', label: 'Rascunhos', count: drafts }] : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 px-2 pb-3">
      {options.length > 1 && <Segment label="Mostrar" options={options} value={filter} onChange={onFilter} />}
      {categories.length > 1 && (
        <SearchSelect aria-label="Categoria" className="h-8 max-lg:h-10" value={category} onValueChange={onCategory}>
          <option value="">Todas as categorias</option>
          {categories.map(([name, count]) => <option key={name} value={name}>{`${name} (${count})`}</option>)}
        </SearchSelect>
      )}
    </div>
  );
}
