'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AuthFormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  showToggle?: boolean;
}

export function AuthFormInput({ className, type, showToggle, ...props }: AuthFormInputProps) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword && showToggle ? (visible ? 'text' : 'password') : type;

  return (
    <div className="relative">
      <input
        type={inputType}
        className={cn(
          'flex h-11 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base sm:text-sm text-[var(--title)] outline-none transition-colors placeholder:text-[var(--placeholder)] hover:border-[var(--border-strong)]',
          'focus:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]',
          showToggle && 'pr-12',
          className,
        )}
        {...props}
      />
      {isPassword && showToggle && (
        <button
          type="button"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-[var(--accent)] text-[var(--placeholder)] transition-colors hover:text-[var(--muted)]"
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      )}
    </div>
  );
}
