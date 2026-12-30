'use client';

import { useRef } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { METHODS, type ConnectMethod } from './connect-model';

const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** Formas de conectar, em escolha única. Setas trocam a opção, como em um grupo de rádio nativo. */
export function MethodList({ labelledBy, methods, value, badges, disabled, onPick }: {
  labelledBy: string;
  methods: ConnectMethod[];
  value: ConnectMethod;
  badges: Partial<Record<ConnectMethod, string>>;
  disabled: boolean;
  onPick: (method: ConnectMethod) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(event: React.KeyboardEvent) {
    const step = STEP[event.key];
    if (!step || disabled) return;
    event.preventDefault();
    const next = (methods.indexOf(value) + step + methods.length) % methods.length;
    onPick(methods[next]);
    listRef.current?.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
  }

  return (
    <div ref={listRef} role="radiogroup" aria-labelledby={labelledBy} onKeyDown={onKeyDown} className="grid gap-1">
      {methods.map((method) => {
        const checked = method === value;
        const badge = badges[method];
        return (
          <button
            key={method}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => onPick(method)}
            className="group flex w-full items-start gap-3 rounded-[var(--radius-control)] p-3 text-left text-[13px] leading-5 text-[var(--muted)] hover:bg-[var(--surface-hover)] focus-visible:-outline-offset-2 disabled:opacity-60 aria-checked:bg-[var(--selected)] aria-checked:text-[var(--on-selected)]"
          >
            <span aria-hidden="true" className={cn('m-0.5 size-4 shrink-0 rounded-full border-2 border-[var(--border-strong)]', checked && 'border-[5px] border-[var(--on-selected)]')} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                <strong className="text-[14px] font-semibold text-[var(--title)]">{METHODS[method].name}</strong>
                {badge && <span className="font-semibold text-[var(--positive)] group-aria-checked:text-[var(--on-selected)]">{badge}</span>}
              </span>
              {METHODS[method].text}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function MethodListSkeleton({ count }: { count: number }) {
  return (
    <div aria-hidden="true" className="grid gap-1">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex gap-3 p-3"><Skeleton className="size-5 rounded-full" /><div className="grid flex-1 gap-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-4/5" /></div></div>
      ))}
    </div>
  );
}
