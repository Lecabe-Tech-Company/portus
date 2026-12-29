'use client';

import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Check, CircleAlert, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { controlClasses } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export const linkButton = 'text-[13px] font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline disabled:opacity-50';

type AuthFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  /** Ação curta ao lado do rótulo. Em campo de senha, o lugar é do botão de mostrar. */
  aside?: ReactNode;
  /** Começa com o cursor aqui. Em tela de toque não, para o teclado não cobrir a tela. */
  focusFirst?: boolean;
};

/** Campo das telas de entrada: alto o bastante para o toque, com ajuda e erro logo abaixo. */
export function AuthField({ id, label, hint, error, aside, focusFirst, type, className, ...props }: AuthFieldProps) {
  const ref = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';

  useEffect(() => {
    if (focusFirst && window.matchMedia('(pointer: fine)').matches) ref.current?.focus({ preventScroll: true });
  }, [focusFirst]);

  const toggle = (
    <button type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} aria-controls={id} onClick={() => setVisible((v) => !v)} className={cn(linkButton, 'min-h-0! pointer-coarse:-my-2.5 pointer-coarse:py-2.5')}>
      {visible ? 'Ocultar' : 'Mostrar'}
    </button>
  );

  return (
    <FormField id={id} label={label} hint={hint} error={error} aside={isPassword ? toggle : aside}>
      {(control) => (
        <input ref={ref} type={isPassword && visible ? 'text' : type} className={cn(controlClasses, 'h-11 px-3 sm:text-[14px]', className)} {...control} {...props} />
      )}
    </FormField>
  );
}

/** Regra do servidor para senha nova. O texto conta o que falta enquanto a pessoa digita. */
export const MIN_PASSWORD = 10;

export function NewPasswordField(props: Omit<AuthFieldProps, 'type' | 'hint' | 'minLength'> & { value: string }) {
  const missing = MIN_PASSWORD - props.value.length;
  const hint = missing <= 0 ? 'Tamanho certo.' : missing === MIN_PASSWORD ? `Pelo menos ${MIN_PASSWORD} caracteres.` : missing === 1 ? 'Falta 1 caractere.' : `Faltam ${missing} caracteres.`;
  return (
    <div className="grid gap-2">
      <AuthField type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} hint={hint} {...props} />
      <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-[var(--tile)]">
        <span className={cn('block h-full rounded-full transition-[width] duration-200', missing > 0 ? 'bg-[var(--accent)]' : 'bg-[var(--positive)]')}
          style={{ width: `${Math.min(100, (100 * props.value.length) / MIN_PASSWORD)}%` }} />
      </span>
    </div>
  );
}

const ALERT = {
  error: { icon: CircleAlert, look: 'bg-[var(--danger-soft)] text-[var(--danger)]' },
  success: { icon: Check, look: 'bg-[var(--positive-soft)] text-[var(--positive)]' },
  info: { icon: Info, look: 'bg-[var(--tile)] text-[var(--text)]' },
};

export function FormAlert({ tone = 'error', children }: { tone?: keyof typeof ALERT; children: ReactNode }) {
  const { icon: Icon, look } = ALERT[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex gap-2 rounded-[var(--radius-card)] px-4 py-3 text-[14px] leading-5', look)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

export function SubmitButton({ loading, children }: { loading?: boolean; children: ReactNode }) {
  return <Button type="submit" size="lg" loading={loading} className="mt-2 h-11 w-full">{children}</Button>;
}
