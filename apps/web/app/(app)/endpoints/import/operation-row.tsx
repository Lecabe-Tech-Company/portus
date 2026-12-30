'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { plural } from '@/components/rest-apis/model';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { ImportedOperationPreview } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Um endpoint achado na documentação. O identificador só abre para edição quando alguém pede ou quando repete. */
export function OperationRow({ operation, slug, on, conflict, disabled, onToggle, onSlug }: {
  operation: ImportedOperationPreview;
  slug: string;
  on: boolean;
  conflict: boolean;
  disabled: boolean;
  onToggle: (on: boolean) => void;
  onSlug: (slug: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { method, name, path, description, compatible, incompatibleReason, warnings, urlParams, inputSchema, outputSchema, tags } = operation;
  const facts = [
    urlParams.length > 0 && plural(urlParams.length, 'parâmetro', 'parâmetros'),
    inputSchema && 'corpo descrito',
    outputSchema && 'resposta descrita',
    ...tags.slice(0, 2),
  ].filter(Boolean).join(', ');
  return (
    <div className="flex min-h-14 items-center gap-3 border-b border-[var(--border)] px-3 py-2">
      <span className="w-14 shrink-0 font-mono text-[12px] text-[var(--muted)] max-sm:w-12">{method}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-[475] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{name}</p>
        <p className="truncate font-mono text-[11px] leading-4 text-[var(--muted)]" title={path}>{path}</p>
        {description && description !== name && <p className="line-clamp-1 text-[13px] leading-5 text-[var(--text)]">{description}</p>}
        {(incompatibleReason || warnings.length > 0) && <p className="text-[13px] leading-5 text-[var(--warning)] [overflow-wrap:anywhere]">{[incompatibleReason, ...warnings].filter(Boolean).join(' ')}</p>}
      </div>
      {compatible && (
        <div className={cn('w-64 shrink-0 text-right max-md:hidden', (conflict || editing) && 'max-md:block max-md:w-32')}>
          {conflict || editing ? (
            <>
              <Input aria-label={`Identificador de ${name}`} aria-invalid={conflict || undefined} autoFocus={editing && !conflict} disabled={disabled} className="font-mono text-[12px]" maxLength={40} value={slug}
                onChange={(event) => onSlug(event.target.value)} onBlur={() => setEditing(false)} />
              {conflict && <p className="mt-1 text-[12px] leading-4 text-[var(--danger)]">Identificador repetido</p>}
            </>
          ) : (
            <button type="button" disabled={disabled} onClick={() => setEditing(true)} aria-label={`Mudar o identificador de ${name}: ${slug}`}
              className="group inline-flex max-w-full items-center gap-1 rounded-[var(--radius-control)] px-2 py-1 font-mono text-[12px] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--title)]">
              <span className="truncate">{slug}</span><Pencil className="size-3 shrink-0" aria-hidden="true" />
            </button>
          )}
          {facts && !conflict && <p className="truncate px-2 text-[12px] leading-4 text-[var(--muted)]">{facts}</p>}
        </div>
      )}
      {compatible && <Switch aria-label={`${on ? 'Tirar' : 'Incluir'} ${name}`} checked={on} disabled={disabled} onCheckedChange={onToggle} />}
    </div>
  );
}
