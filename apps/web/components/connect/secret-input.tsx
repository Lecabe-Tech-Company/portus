'use client';

import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Campo de segredo: digitado escondido, com um botão para conferir o que foi colado. */
export function SecretInput({ className, wrapperClassName, ...props }: Omit<ComponentProps<typeof Input>, 'type'> & { wrapperClassName?: string }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <span className={cn('relative block min-w-0', wrapperClassName)}>
      <Input {...props} type={shown ? 'text' : 'password'} autoComplete="off" spellCheck={false} className={cn('code-block pr-10', className)} />
      <button
        type="button"
        aria-label={shown ? 'Esconder' : 'Mostrar'}
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
        className="absolute inset-y-0 right-0 grid min-h-0! w-10 place-items-center rounded-[var(--radius-control)] text-[var(--muted)] hover:text-[var(--title)] focus-visible:-outline-offset-2"
      >
        <Icon className="size-4" aria-hidden="true" />
      </button>
    </span>
  );
}
