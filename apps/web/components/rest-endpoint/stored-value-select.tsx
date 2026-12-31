import { SearchSelect } from '@/components/ui/search-select';
import type { StoredValueMetadata } from '@/lib/types';
import { SELECT } from './draft';

/** Insere a referência a um segredo ou variável, no formato que o servidor troca na hora da chamada. */
export function StoredValueSelect({ values, label, onInsert }: { values: StoredValueMetadata[]; label: string; onInsert: (reference: string) => void }) {
  return (
    <SearchSelect aria-label={label} className={SELECT} value="" onValueChange={(id) => {
      const item = values.find((value) => value.id === id);
      if (item) onInsert(`{{${item.kind === 'secret' ? 'secrets' : 'variables'}.${item.name}}}`);
    }}>
      <option value="">Usar segredo ou variável</option>
      {values.map((value) => <option key={value.id} value={value.id}>{`${value.kind === 'secret' ? 'Segredo' : 'Variável'}: ${value.name}`}</option>)}
    </SearchSelect>
  );
}
