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
          'flex h-11 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--title)] outline-none transition-colors placeholder:text-[var(--placeholder)] hover:border-[var(--border-strong)]',
          'focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--focus-ring)]',
          showToggle && 'pr-12',
          className,
        )}
        {...props}
      />
      {isPassword && showToggle && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--placeholder)] transition-colors hover:text-[var(--muted)]"
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      )}
    </div>
  );
}
