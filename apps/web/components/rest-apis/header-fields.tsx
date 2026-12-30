import { Trash2 } from 'lucide-react';
import { IconButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Cabeçalho secreto de uma instância. `suggested` veio do modelo: o nome é fixo e só o valor muda. */
export interface HeaderField {
  name: string;
  value: string;
  prefix?: string;
  valueSet?: boolean;
  suggested?: boolean;
}

export const blankHeader = (): HeaderField => ({ name: '', value: '' });

/** Junta o que o modelo sugere com o que a instância já tem salvo, sem repetir o nome. */
export function headerFieldsFrom(suggested: { name: string; prefix?: string }[] = [], saved: { name: string; valueSet: boolean }[] = []): HeaderField[] {
  const fields = new Map<string, HeaderField>(suggested.map(({ name, prefix }) => [name.toLowerCase(), { name, prefix, value: '', suggested: true }]));
  for (const { name, valueSet } of saved) fields.set(name.toLowerCase(), { ...(fields.get(name.toLowerCase()) ?? { name, value: '' }), valueSet });
  return [...fields.values()];
}

/** Completa "Bearer " e afins quando a pessoa cola só o token. */
function withPrefix({ value, prefix }: HeaderField) {
  const text = value.trim();
  if (!text || !prefix || text.toLowerCase().startsWith(prefix.trim().toLowerCase())) return text;
  return prefix + text;
}

export const headerPayload = (fields: HeaderField[]) => fields.filter((field) => field.name.trim()).map((field) => ({ name: field.name.trim(), value: withPrefix(field) }));

/** Cabeçalhos editáveis: os sugeridos pelo modelo viram campos; os outros, linhas de nome e valor. Vazio mantém o valor salvo, que nunca volta do servidor. */
export function HeaderFields({ fields, onChange, disabled }: { fields: HeaderField[]; onChange: (fields: HeaderField[]) => void; disabled?: boolean }) {
  const patch = (index: number, change: Partial<HeaderField>) => onChange(fields.map((field, at) => (at === index ? { ...field, ...change } : field)));
  if (!fields.length) return null;
  const valueInput = (field: HeaderField, index: number) => (
    <Input id={`header-${index}`} aria-label={`Valor de ${field.name || `cabeçalho ${index + 1}`}`} type="password" autoComplete="new-password" maxLength={8192} className="h-10" disabled={disabled}
      placeholder={field.valueSet ? 'Salvo. Deixe vazio para manter' : field.prefix?.trim() ? `Valor, sem o ${field.prefix.trim()}` : 'Valor'} value={field.value} onChange={(event) => patch(index, { value: event.target.value })} />
  );
  const removeButton = (field: HeaderField, index: number) => (
    <IconButton className="size-10" disabled={disabled} aria-label={`Tirar ${field.name || 'cabeçalho'}`} onClick={() => onChange(fields.filter((_, at) => at !== index))}><Trash2 aria-hidden="true" /></IconButton>
  );
  return (
    <ul className="grid items-end gap-4 sm:grid-cols-2">
      {fields.map((field, index) => (field.suggested ? (
        <li key={index} className="min-w-0">
          <label htmlFor={`header-${index}`} className="mb-2 block font-mono text-[12px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{field.name}</label>
          <div className="flex gap-2">{valueInput(field, index)}{field.valueSet && removeButton(field, index)}</div>
        </li>
      ) : (
        <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Input aria-label={`Nome do cabeçalho ${index + 1}`} placeholder="X-Filial" className="h-10 font-mono max-sm:col-span-2" maxLength={100} value={field.name} disabled={disabled} onChange={(event) => patch(index, { name: event.target.value })} />
          {valueInput(field, index)}
          {removeButton(field, index)}
        </li>
      )))}
    </ul>
  );
}
