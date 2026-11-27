'use client';

import { Plus, Trash2 } from 'lucide-react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Button, IconButton } from '@/components/ui/button';
import type { ConfigField } from '@/lib/types';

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
  if (!schema.length) return <p className="text-[13px] text-[var(--muted)]">Este MCP não precisa de configuração.</p>;
  return (
    <div className="grid gap-4">
      {schema.map((f) => {
        const isSet = secretKeysSet.includes(f.key);
        return (
          <FormField
            key={f.key}
            id={`cfg-${f.key}`}
            label={
              <span className="inline-flex items-center gap-2">
                {f.label}
                <span className="code-block text-[11px] font-normal text-[var(--placeholder)]">{f.name || f.key}</span>
              </span>
            }
            required={f.required && !isSet}
            optional={!f.required}
            hint={isSet ? 'Valor salvo. Deixe em branco para manter.' : f.description}
            error={errors[`values.${f.key}`] ?? errors[f.key]}
          >
            <Input
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
              className="code-block"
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

export function HeaderFields({ rows, onChange }: { rows: HeaderRow[]; onChange: (rows: HeaderRow[]) => void }) {
  return (
    <div className="grid gap-2">
      {rows.map((h, i) => (
        <div key={i} className="flex gap-2">
          <Input
            aria-label="Nome do header"
            placeholder="Authorization"
            className="code-block w-2/5"
            value={h.name}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
          />
          <Input
            aria-label="Valor do header"
            type="password"
            autoComplete="off"
            placeholder={h.valueSet ? '•••••••• (salvo)' : 'Bearer …'}
            className="code-block flex-1"
            value={h.value}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))}
          />
          <IconButton aria-label="Remover header" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { name: '', value: '' }])}>
          <Plus /> Adicionar header
        </Button>
      </div>
    </div>
  );
}
