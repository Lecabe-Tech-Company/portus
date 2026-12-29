'use client';

import { Plus, Trash2 } from 'lucide-react';
import { SecretInput } from '@/components/connect/secret-input';
import { Button, IconButton } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { ConfigField } from '@/lib/types';

const CONTROL = 'code-block h-10';

/** Formulário de configuração a partir do configSchema do template (env/header/arg). */
export function ConfigFields({
  schema,
  values,
  onChange,
  errors,
  secretKeysSet = [],
}: {
  schema: ConfigField[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  errors: Record<string, string>;
  secretKeysSet?: string[];
}) {
  if (!schema.length) return <p className="text-[13px] text-[var(--muted)]">Este conector não pede nenhum dado.</p>;
  const saved = new Set(secretKeysSet);
  return (
    <div className="grid gap-4">
      {schema.map((f) => {
        const isSet = saved.has(f.key);
        const Control = f.secret ? SecretInput : Input;
        return (
          <FormField
            key={f.key}
            id={`cfg-${f.key}`}
            label={f.label}
            required={f.required && !isSet}
            optional={!f.required}
            hint={isSet ? 'Valor salvo. Deixe em branco para manter.' : (f.description || <>Vai como <span className="font-mono">{f.name || f.key}</span>.</>)}
            error={errors[`values.${f.key}`] ?? errors[f.key]}
          >
            <Control
              autoComplete="off"
              spellCheck={false}
              className={CONTROL}
              placeholder={isSet ? '••••••••' : undefined}
              value={values[f.key] ?? ''}
              onChange={(e) => onChange({ ...values, [f.key]: e.target.value })}
            />
          </FormField>
        );
      })}
    </div>
  );
}

export type HeaderRow = { name: string; value: string; valueSet?: boolean };

/** Cabeçalhos HTTP enviados em toda chamada: nome e valor, um por linha. */
export function HeaderFields({ rows, onChange }: { rows: HeaderRow[]; onChange: (rows: HeaderRow[]) => void }) {
  const update = (index: number, patch: Partial<HeaderRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className="grid gap-4">
      {rows.map((row, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-end gap-2 max-sm:grid-cols-[minmax(0,1fr)_auto]">
          <FormField id={`header-name-${i}`} label="Nome do header" className="max-sm:col-span-2">
            <Input autoComplete="off" spellCheck={false} placeholder="X-API-Key" className={CONTROL} value={row.name} onChange={(e) => update(i, { name: e.target.value })} />
          </FormField>
          <FormField id={`header-value-${i}`} label="Chave">
            <SecretInput placeholder={row.valueSet ? 'Salva. Em branco, continua a mesma' : undefined} className={CONTROL} value={row.value} onChange={(e) => update(i, { value: e.target.value })} />
          </FormField>
          <IconButton type="button" aria-label={`Remover header ${row.name || i + 1}`} className="size-10" disabled={rows.length === 1} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <Button type="button" variant="ghost" className="-ml-4 justify-self-start max-lg:h-10" onClick={() => onChange([...rows, { name: '', value: '' }])}>
        <Plus /> Mais um header
      </Button>
    </div>
  );
}
