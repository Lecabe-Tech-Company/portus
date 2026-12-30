import { Plus, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { StoredValueMetadata } from '@/lib/types';
import { FIELD, removeAt, replaceAt, type EndpointDraft, type HeaderRow, type PatchDraft } from './draft';
import { FormSection } from './section';
import { StoredValueSelect } from './stored-value-select';

/** Cabeçalhos próprios do endpoint, com valor fixo ou vindo de um segredo. */
export function HeadersTab({ draft, patch, error, stored, storedError }: { draft: EndpointDraft; patch: PatchDraft; error?: string; stored: StoredValueMetadata[]; storedError: boolean }) {
  const { headers } = draft;
  const change = (index: number, value: Partial<HeaderRow>) => patch({ headers: replaceAt(headers, index, value) });
  return (
    <FormSection title="Cabeçalhos" description="Vão em toda chamada deste endpoint, junto com a autenticação da API."
      actions={<Button type="button" variant="outline" className="max-lg:h-10" onClick={() => patch({ headers: [...headers, { name: '', value: '', secret: true }] })}><Plus aria-hidden="true" /> Cabeçalho</Button>}>
      {error && <p role="alert" className="mb-2 text-[13px] text-[var(--danger)]">{error}</p>}
      {storedError && <p className="mb-2 text-[13px] text-[var(--warning)]">Não deu para carregar os segredos e as variáveis. As referências já usadas continuam valendo.</p>}
      {!headers.length && <p className="border-t border-[var(--border)] py-4 text-[13px] text-[var(--muted)]">Nenhum cabeçalho próprio.</p>}
      <ul>
        {headers.map((header, index) => {
          const name = header.name || `cabeçalho ${index + 1}`;
          return (
            <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t border-[var(--border)] py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_112px_224px_32px]">
              <Input aria-label={`Nome do cabeçalho ${index + 1}`} className={`${FIELD} font-mono max-lg:col-span-2`} placeholder="Authorization" value={header.name} onChange={(event) => change(index, { name: event.target.value })} />
              {header.template !== undefined
                ? <Input aria-label={`Referência de ${name}`} className={`${FIELD} font-mono max-lg:col-span-2`} value={header.template} onChange={(event) => change(index, { template: event.target.value, value: '', secret: true })} />
                : <Input aria-label={`Valor de ${name}`} className={`${FIELD} font-mono max-lg:col-span-2`} type={header.secret ? 'password' : 'text'} autoComplete="off" placeholder={header.secret && header.valueSet ? 'Salvo. Deixe vazio para manter' : 'Valor'} value={header.value} onChange={(event) => change(index, { value: event.target.value })} />}
              {header.template !== undefined
                ? <Button type="button" variant="link" className="justify-self-start px-0 max-lg:min-h-10" onClick={() => change(index, { template: undefined, value: '', valueSet: false })}>Usar valor fixo</Button>
                : <label className="flex min-h-8 items-center gap-2 text-[13px] text-[var(--title)] max-lg:min-h-10"><Checkbox checked={header.secret} onCheckedChange={(value) => change(index, { secret: value === true })} /> Esconder</label>}
              <div className="max-lg:col-start-1 max-lg:row-start-3"><StoredValueSelect values={stored} label={`Segredo ou variável em ${name}`}
                onInsert={(reference) => change(index, { value: '', secret: true, template: (header.template ?? (header.name.toLowerCase() === 'authorization' ? 'Bearer ' : '')) + reference })} /></div>
              <IconButton type="button" className="max-lg:size-10" aria-label={`Tirar ${name}`} onClick={() => patch({ headers: removeAt(headers, index) })}><Trash2 aria-hidden="true" /></IconButton>
            </li>
          );
        })}
      </ul>
    </FormSection>
  );
}
