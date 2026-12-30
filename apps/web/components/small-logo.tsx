import { ConnectorLogo } from '@/components/connector-logo';
import type { PickerItem } from '@/lib/grant-access';
import { cn } from '@/lib/utils';

/** Logo de conector no tamanho das linhas de acesso, com fundo que aparece sobre o painel. */
export function SmallLogo({ item }: { item: Pick<PickerItem, 'name' | 'logoUrl' | 'transport'> }) {
  return <ConnectorLogo logoUrl={item.logoUrl} name={item.name} transport={item.transport} className={cn('size-6 rounded-md p-0.5 [&_svg]:size-3.5', !item.logoUrl && 'bg-[var(--surface-muted)] text-[var(--title)] lg:bg-[var(--background)]')} />;
}
