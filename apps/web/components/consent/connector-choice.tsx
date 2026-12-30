'use client';

import { McpPicker, type PickerItem } from '@/components/mcp-picker';
import { Button } from '@/components/ui/button';
import type { GrantScopeMap } from '@/lib/types';

export type ConnectorMode = 'all' | 'some';

/** Todos os conectores ativos, cada um com tudo que tem. É uma foto de agora: o servidor grava a lista. */
export function fullScope(items: PickerItem[]): GrantScopeMap {
  return Object.fromEntries(items.filter((item) => item.status !== 'disabled').map((item) => [item.id, { allowedTools: null, allowedEndpoints: null }]));
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Duas respostas prontas para a pergunta principal. A lista completa só aparece para quem quer escolher. */
export function ConnectorChoice({ items, mode, onModeChange, scope, onScopeChange }: {
  items: PickerItem[];
  mode: ConnectorMode;
  onModeChange: (mode: ConnectorMode) => void;
  scope: GrantScopeMap;
  onScopeChange: (scope: GrantScopeMap) => void;
}) {
  const active = items.filter((item) => item.status !== 'disabled').length;
  const picked = Object.keys(scope).length;

  if (!active) {
    return (
      <p className="rounded-[var(--radius-tile)] bg-[var(--tile)] p-4 text-[14px] text-[var(--text)]">
        Você ainda não tem conectores ativos. Dá para autorizar agora e liberar os conectores depois, em Conexões.
      </p>
    );
  }

  const options = [
    { value: 'all' as const, label: 'Todos os meus conectores', text: `Hoje ${active === 1 ? 'é' : 'são'} ${plural(active, 'conector', 'conectores')}, com tudo que cada um tem. Conector novo só entra se você liberar.` },
    { value: 'some' as const, label: 'Só alguns', text: 'Você escolhe agora os conectores, as ferramentas e os endpoints.' },
  ];
  return (
    <div>
      <fieldset className="grid gap-2 sm:grid-cols-2 sm:gap-4">
        <legend className="sr-only">Conectores que este agente pode usar</legend>
        {options.map((option) => (
          <label key={option.value} className="flex items-start gap-3 rounded-[var(--radius-tile)] bg-[var(--tile)] p-4 text-[14px] transition-colors hover:bg-[var(--surface-hover)] has-checked:bg-[var(--selected)] has-checked:text-[var(--on-selected)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--focus-ring)]">
            <input type="radio" name="conectores" value={option.value} checked={mode === option.value} onChange={() => onModeChange(option.value)}
              className="mt-0.5 size-4 shrink-0 appearance-none rounded-full border-2 border-[var(--border-strong)] bg-[var(--background)] outline-none checked:border-[5px] checked:border-[var(--on-selected)] focus-visible:shadow-none" />
            <span>
              <span className="block font-semibold">{option.label}</span>
              <span className="mt-0.5 block text-[13px] leading-5">{option.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {mode === 'some' && (
        <div className="mt-4 motion-safe:animate-[fade-in_160ms_ease-out]">
          {/* Escolher poucos entre muitos é mais rápido partindo do zero. */}
          <div className="mb-2 flex flex-wrap gap-x-6">
            <Button type="button" variant="link" disabled={!picked} onClick={() => onScopeChange({})} className="pointer-coarse:h-10">Tirar todos</Button>
            <Button type="button" variant="link" disabled={picked === active} onClick={() => onScopeChange({ ...fullScope(items), ...scope })} className="pointer-coarse:h-10">Incluir todos</Button>
          </div>
          <McpPicker items={items} value={scope} onChange={onScopeChange} />
        </div>
      )}
    </div>
  );
}
