'use client';

import { Button } from '@/components/ui/button';
import { AlertCircle } from 'lucide-react';
import { AuthFormInput } from './auth-form-input';

/** Campo de auth: rótulo visível, input de 44px, erro logo abaixo. */
export function AuthField({
  id,
  label,
  error,
  aside,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; error?: string; aside?: React.ReactNode; showToggle?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-[13px] font-medium text-[var(--title)]">
          {label}
        </label>
        {aside}
      </div>
      <AuthFormInput id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} {...props} />
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-[13px] text-[var(--danger)]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

export function FormAlert({ tone = 'error', children }: { tone?: 'error' | 'info' | 'success'; children: React.ReactNode }) {
  const cls =
    tone === 'error'
      ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
      : tone === 'success'
        ? 'border-[var(--positive-border)] bg-[var(--positive-soft)] text-[var(--positive)]'
        : 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-[var(--radius-control)] border px-3.5 py-2.5 text-[13.5px] leading-5 ${cls}`}>
      {children}
    </div>
  );
}

export function SubmitButton({ loading, children }: { loading?: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" loading={loading} className="h-11 w-full text-sm">{children}</Button>
  );
}
