import Link from 'next/link';
import type { OfficialRestApi } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ApiMark } from './awning';

const TILE = 'flex min-h-32 w-full min-w-0 flex-col items-start justify-between gap-4 rounded-[var(--radius-tile)] bg-[var(--tile)] p-4 text-left hover:bg-[var(--surface-hover)]';

/** Modelo pronto do Plugway: abre a importação, por link ou por escolha na própria tela. `href` leva a outro lugar. */
export function ModelTile({ model, note, disabled, onPick, href = `/endpoints/import?preset=${encodeURIComponent(model.slug)}` }: {
  model: OfficialRestApi;
  note?: string;
  disabled?: boolean;
  onPick?: () => void;
  href?: string;
}) {
  const content = (
    <>
      <ApiMark name={model.name} />
      <span className="block w-full min-w-0">
        <strong className="block text-[14px] font-semibold leading-5 text-[var(--title)]">{model.name}</strong>
        <span className="line-clamp-2 text-[13px] leading-5 text-[var(--muted)]">{note ?? model.summary}</span>
      </span>
    </>
  );
  if (onPick) return <button type="button" disabled={disabled} onClick={onPick} className={cn(TILE, 'disabled:opacity-60')}>{content}</button>;
  return <Link href={href} className={TILE}>{content}</Link>;
}
