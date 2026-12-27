'use client';

import { useMemo } from 'react';
import { GroupedPicker, type PickItem } from '@/components/grouped-picker';
import { Button } from '@/components/ui/button';
import { categorize, skillCategory } from '@/lib/categorize';
import { cn } from '@/lib/utils';

export type SkillOption = {
  id: string;
  name: string;
  description: string;
  packageName?: string;
  packageId?: string;
  key?: string;
  slug?: string;
  sourcePath?: string | null;
  plugin?: { client: 'codex' | 'claude-code'; name: string; manifestPath: string }[] | null;
  dependencies: string[];
};

/**
 * UX-01: skills agrupadas por pacote e categoria (pasta de origem ou prefixo do nome), sem paginação.
 * Mesmas props de antes; `selectAllRevision` mostra os atalhos "Todas" e "Nenhuma".
 */
export function SkillPicker({ items, selected, onChange, legend = 'Skills liberadas', selectAllRevision = false, className }: {
  items: SkillOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  legend?: string;
  selectAllRevision?: boolean;
  className?: string;
}) {
  const pickItems = useMemo<PickItem[]>(() => {
    const multiPackage = new Set(items.map((s) => s.packageId ?? s.packageName)).size > 1;
    const paths = new Map(items.map((s) => [`${s.packageId ?? ''}/${s.key ?? s.slug}`, s.sourcePath]));
    const byPackage = new Map<string, SkillOption[]>();
    for (const s of items) {
      const p = s.packageName ?? 'Skills';
      byPackage.set(p, [...(byPackage.get(p) ?? []), s]);
    }
    return [...byPackage].flatMap(([pkg, list]) =>
      [...categorize(list, (s) => s.key ?? s.slug ?? s.name, skillCategory)].flatMap(([category, group]) =>
        group.map((s) => ({
          id: s.id,
          label: s.plugin?.length ? `${s.name} (plugin)` : s.name,
          description: [
            s.description,
            s.dependencies.length
              ? `Também requer: ${s.dependencies.map((key) => (key.includes('@') ? paths.get(`${s.packageId ?? ''}/${key}`) ?? key : key)).join(', ')}`
              : '',
            s.sourcePath ?? '',
          ].filter(Boolean).join('\n'),
          group: category,
          ...(multiPackage ? { section: pkg } : {}),
        })),
      ),
    );
  }, [items]);

  return (
    <fieldset className={cn('flex min-h-0 min-w-0 flex-1 flex-col gap-2', className)}>
      <legend className="sr-only">{legend}</legend>
      <GroupedPicker
        items={pickItems}
        selected={selected}
        onChange={onChange}
        noun="skills"
        searchLabel="Buscar skill por nome, descrição ou grupo"
        emptyText="Nenhuma skill disponível para seleção."
        toolbar={selectAllRevision && items.length > 1 && (
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => onChange(items.map((s) => s.id))}>Todas</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => onChange([])}>Nenhuma</Button>
          </>
        )}
      />
    </fieldset>
  );
}
