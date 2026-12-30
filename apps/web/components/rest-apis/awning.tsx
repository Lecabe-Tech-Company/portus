import { cn } from '@/lib/utils';
import styles from './street.module.css';

/** Uma cor por instância, na mesma ordem em toda tela, para reconhecer a fachada também nas barras. */
const COLORS = ['#F2A17B', '#5F93B8', '#B5A33C', '#A877A6', '#4F9A8F'] as const;

export const awningColor = (index: number) => COLORS[index % COLORS.length];

/** Expõe a cor da instância para o toldo e as barras dentro do elemento. */
export const awningStyle = (color: string) => ({ '--awning': color }) as React.CSSProperties;

export function Awning({ color, small = false, className }: { color: string; small?: boolean; className?: string }) {
  return <span aria-hidden="true" style={awningStyle(color)} className={cn(styles.awning, small && styles.awningSmall, className)} />;
}

/** Sinal da API: a inicial do nome, já que as APIs não têm logo no servidor. */
export function ApiMark({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('display grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] border border-[var(--logo-line)] bg-[var(--logo-tile)] text-[14px] text-[#22211F]', className)}>
      {name.trim().charAt(0).toUpperCase() || 'A'}
    </span>
  );
}
