'use client';

import * as React from 'react';
import { AlertCircle } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

type ControlProps = {
  id: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-required'?: boolean;
};

/**
 * Associa rótulo persistente, ajuda e erro ao controle. O controle recebe id e aria-*
 * por render-prop ou por clonagem do filho único.
 */
export function FormField({
  id,
  label,
  hint,
  error,
  required,
  optional,
  aside,
  announce,
  className,
  children,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
  /** O erro entra como alerta: o leitor de tela o anuncia mesmo com o foco já no campo, onde nenhuma mudança de foco o leria. */
  announce?: boolean;
  /** Ação curta alinhada à direita do rótulo (ex.: "Enviar arquivo"). */
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactElement<ControlProps> | ((props: ControlProps) => React.ReactNode);
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  const controlProps: ControlProps = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'aria-required': required || undefined,
  };

  return (
    <div className={cn('grid gap-2', className)}>
      <div className="flex min-h-5 items-center justify-between gap-3">
        <Label htmlFor={id}>
          {label}
          {required && (
            <span className="ml-0.5 text-[var(--danger)]" aria-hidden="true">
              *
            </span>
          )}
          {optional && <span className="ml-1 font-normal text-[var(--placeholder)]">(opcional)</span>}
        </Label>
        {aside}
      </div>
      {typeof children === 'function' ? children(controlProps) : React.cloneElement(children, controlProps)}
      {error ? (
        <p id={errorId} role={announce ? 'alert' : undefined} className="flex items-start gap-1.5 text-[13px] leading-5 text-[var(--danger)]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-[13px] leading-5 text-[var(--muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
