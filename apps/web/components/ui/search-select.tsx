'use client';

import { Children, isValidElement, useRef, useState, type AriaAttributes, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { controlClasses } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Props = AriaAttributes & {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
};

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

export function SearchSelect({ children, value, onValueChange, disabled, className, ...aria }: Props) {
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const options = Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value: string; children: ReactNode; disabled?: boolean }>(child) || child.type !== 'option') return [];
    return [{ ...child.props, label: Children.toArray(child.props.children).join('') }];
  });
  const selected = options.find(item => item.value === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button {...aria} type="button" role="combobox" disabled={disabled}
          onKeyDown={event => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
            }
          }}
          className={cn(controlClasses, 'inline-flex h-10 w-auto min-w-0 max-w-full items-center justify-between gap-2 px-3 text-left', className)}
        >
          <span className="truncate">{selected?.label || 'Selecionar…'}</span>
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-[var(--muted)]" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={5} collisionPadding={10} aria-label="Escolher opção"
          onOpenAutoFocus={event => { event.preventDefault(); searchRef.current?.focus(); }}
          className="z-[80] flex max-h-[var(--radix-popover-content-available-height)] w-[max(14rem,var(--radix-popover-trigger-width))] max-w-[var(--radix-popover-content-available-width)] overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] text-[var(--title)] shadow-[var(--shadow-modal)]"
        >
          <Command label="Buscar opção" loop defaultValue={selected && 'option:' + selected.value}
            filter={(_key, query, keywords) => normalize(keywords?.[0] ?? '').includes(normalize(query)) ? 1 : 0}
            className="flex min-h-0 w-full flex-col"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-3">
              <Search aria-hidden="true" className="size-4 text-[var(--muted)]" />
              <Command.Input ref={searchRef} autoComplete="off" placeholder="Buscar opção…"
                className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[var(--muted)] sm:text-sm" />
            </div>
            <Command.List label="Opções" className="max-h-64 overflow-y-auto overscroll-contain p-1">
              <Command.Empty className="px-3 py-4 text-sm text-[var(--muted)]"><span role="status">Nenhuma opção encontrada.</span></Command.Empty>
              {options.map(option => (
                <Command.Item key={option.value} value={'option:' + option.value} keywords={[option.label]} disabled={option.disabled}
                  onSelect={() => { setOpen(false); onValueChange(option.value); }}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-control)] px-3 py-2 text-sm data-[selected=true]:bg-[var(--selection)] data-[disabled=true]:opacity-50 sm:min-h-9"
                >
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">{option.label}</span>
                  {option.value === value && <Check aria-label="Opção atual" className="size-4 shrink-0 text-[var(--accent-strong)]" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
