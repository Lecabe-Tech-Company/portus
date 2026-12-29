import { Plus, Trash2, Wand2 } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import type { StoredValueMetadata, UrlParamMapping } from '@/lib/types';
import { EMPTY_PARAM, FIELD, placeholdersOf, removeAt, replaceAt, SELECT, type EndpointDraft, type PatchDraft } from './draft';
import { FormSection } from './section';
import { StoredValueSelect } from './stored-value-select';

const TYPE_LABEL: Record<UrlParamMapping['type'], string> = { string: 'Texto', integer: 'Número inteiro', number: 'Número', boolean: 'Sim ou não' };

function ParamRow({ param, index, variables, onChange, onRemove }: { param: UrlParamMapping; index: number; variables: StoredValueMetadata[]; onChange: (patch: Partial<UrlParamMapping>) => void; onRemove: () => void }) {
  const protectedValue = Boolean(param.variableName);
  return (
    <li className="grid gap-x-3 gap-y-3 border-t border-[var(--border)] py-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_128px_144px_minmax(0,2fr)_32px]">
      <FormField id={`param-name-${index}`} label="Nome na URL"><Input className={`${FIELD} font-mono`} placeholder={param.in === 'path' ? 'id' : 'page'} value={param.name} onChange={(event) => onChange({ name: event.target.value })} /></FormField>
      <FormField id={`param-source-${index}`} label="Nome para o agente" optional><Input className={`${FIELD} font-mono`} placeholder={param.name || 'mesmo nome'} value={param.sourceKey} onChange={(event) => onChange({ sourceKey: event.target.value })} /></FormField>
      <FormField id={`param-in-${index}`} label="Onde vai">
        {(control) => (
          <SearchSelect {...control} className={SELECT} value={param.in} onValueChange={(value) => onChange({ in: value as 'path' | 'query', ...(value === 'path' ? { required: true, multiple: false } : {}) })}>
            <option value="query">Na busca</option>
            <option value="path">No caminho</option>
          </SearchSelect>
        )}
      </FormField>
      <FormField id={`param-type-${index}`} label="Tipo">
        {(control) => (
          <SearchSelect {...control} className={SELECT} value={param.type} onValueChange={(type) => onChange({ type: type as UrlParamMapping['type'] })}>
            {Object.entries(TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect>
        )}
      </FormField>
      <FormField id={`param-default-${index}`} label="Valor padrão" optional><Input className={`${FIELD} font-mono`} disabled={protectedValue} value={param.defaultValue} onChange={(event) => onChange({ defaultValue: event.target.value })} /></FormField>
      <IconButton type="button" className="self-end max-xl:row-start-1 max-xl:hidden" aria-label={`Tirar ${param.name || 'parâmetro'}`} onClick={onRemove}><Trash2 aria-hidden="true" /></IconButton>
      <FormField id={`param-desc-${index}`} label="Explicação para o agente" optional className="xl:col-span-2"><Input className={FIELD} placeholder="Quantos itens por página" value={param.description} onChange={(event) => onChange({ description: event.target.value })} /></FormField>
      <FormField id={`param-variable-${index}`} label="Quem preenche" className="xl:col-span-2">
        {(control) => (
          <SearchSelect {...control} className={SELECT} value={param.variableName ?? ''} onValueChange={(name) => onChange({ variableName: name || undefined, ...(name ? { defaultValue: '', required: false } : {}) })}>
            <option value="">O agente</option>
            {variables.map((variable) => <option key={variable.id} value={variable.name}>{`Variável ${variable.name}`}</option>)}
          </SearchSelect>
        )}
      </FormField>
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 self-end text-[13px] text-[var(--title)] max-lg:min-h-10 xl:col-span-2">
        <label className="flex items-center gap-2"><Checkbox checked={param.required} disabled={protectedValue} onCheckedChange={(value) => onChange({ required: value === true })} /> Obrigatório</label>
        {param.in === 'query' && <label className="flex items-center gap-2" title="Repete o nome na URL, uma vez por valor"><Checkbox checked={Boolean(param.multiple)} disabled={protectedValue} onCheckedChange={(value) => onChange({ multiple: value === true })} /> Aceita vários</label>}
        <Button type="button" variant="ghost" className="ml-auto text-[var(--danger)] max-lg:h-10 xl:hidden" onClick={onRemove}><Trash2 aria-hidden="true" /> Tirar</Button>
      </div>
    </li>
  );
}

/** Valores que entram na URL: os que o agente informa e os que vão sempre. */
export function ParamsTab({ draft, patch, error, stored }: { draft: EndpointDraft; patch: PatchDraft; error?: string; stored: StoredValueMetadata[] }) {
  const { urlParams, fixedQuery } = draft;
  const mapped = new Set(urlParams.filter((param) => param.in === 'path').map((param) => param.name));
  const missing = placeholdersOf(draft.url).filter((name) => !mapped.has(name));
  const variables = stored.filter((value) => value.kind === 'variable');
  return (
    <div className="grid gap-10">
      <FormSection title="Valores da chamada" description="O que o agente informa para montar o endereço." actions={(
        <>
          {missing.length > 0 && <Button type="button" className="max-lg:h-10" onClick={() => patch({ urlParams: [...urlParams, ...missing.map((name) => ({ ...EMPTY_PARAM, name, in: 'path' as const, required: true }))] })}><Wand2 aria-hidden="true" /> Trazer {missing.map((name) => `{${name}}`).join(', ')} da URL</Button>}
          <Button type="button" variant="outline" className="max-lg:h-10" onClick={() => patch({ urlParams: [...urlParams, { ...EMPTY_PARAM }] })}><Plus aria-hidden="true" /> Valor</Button>
        </>
      )}>
        {error && <p role="alert" className="mb-2 text-[13px] text-[var(--danger)]">{error}</p>}
        {!urlParams.length && <p className="border-t border-[var(--border)] py-4 text-[13px] text-[var(--muted)]">Nenhum valor ainda. Escreva {'{id}'} na URL para pedir um dado no caminho, ou adicione um valor de busca, como a página.</p>}
        <ul>{urlParams.map((param, index) => <ParamRow key={index} param={param} index={index} variables={variables} onChange={(change) => patch({ urlParams: replaceAt(urlParams, index, change) })} onRemove={() => patch({ urlParams: removeAt(urlParams, index) })} />)}</ul>
      </FormSection>

      <FormSection title="Valores que vão sempre" description="Entram na busca de toda chamada. O agente não vê e não consegue trocar."
        actions={<Button type="button" variant="outline" className="max-lg:h-10" onClick={() => patch({ fixedQuery: [...fixedQuery, { name: '', value: '' }] })}><Plus aria-hidden="true" /> Valor fixo</Button>}>
        {!fixedQuery.length && <p className="border-t border-[var(--border)] py-4 text-[13px] text-[var(--muted)]">Nenhum. Use para algo como format=json ou o código da empresa. Um segredo exige endereço HTTPS autorizado nele.</p>}
        <ul>
          {fixedQuery.map((row, index) => (
            <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-[var(--border)] py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_224px_32px]">
              <Input aria-label={`Nome do valor fixo ${index + 1}`} className={`${FIELD} font-mono max-lg:col-span-2`} placeholder="format" value={row.name} onChange={(event) => patch({ fixedQuery: replaceAt(fixedQuery, index, { name: event.target.value }) })} />
              <Input aria-label={`Conteúdo de ${row.name || `valor fixo ${index + 1}`}`} className={`${FIELD} font-mono max-lg:col-span-2`} placeholder="json" value={row.value} onChange={(event) => patch({ fixedQuery: replaceAt(fixedQuery, index, { value: event.target.value }) })} />
              <StoredValueSelect values={stored} label="Inserir segredo ou variável" onInsert={(reference) => patch({ fixedQuery: replaceAt(fixedQuery, index, { value: row.value + reference }) })} />
              <IconButton type="button" className="max-lg:size-10" aria-label={`Tirar ${row.name || 'valor fixo'}`} onClick={() => patch({ fixedQuery: removeAt(fixedQuery, index) })}><Trash2 aria-hidden="true" /></IconButton>
            </li>
          ))}
        </ul>
      </FormSection>
    </div>
  );
}
