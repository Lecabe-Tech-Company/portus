'use client';

import { SearchSelect } from '@/components/ui/search-select';

interface Spec { url: string; label: string }

/** Alguns portais publicam várias especificações: aqui se troca a que está sendo lida. */
export function SpecPicker({ specs, current, reading, sections, onPick }: { specs: Spec[]; current: string | null; reading: boolean; sections: boolean; onPick: (spec: Spec) => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius-card)] bg-[var(--tile)] p-4">
      <p id="import-spec" className="min-w-0 flex-1 basis-60 text-[13px]">
        <strong className="text-[var(--title)]">{sections ? `Este portal tem ${specs.length} seções.` : `Este portal publica ${specs.length} especificações.`}</strong> Escolha uma por vez.
      </p>
      <SearchSelect aria-labelledby="import-spec" className="w-full sm:w-80" disabled={reading} value={current ?? ''}
        onValueChange={(url) => { const spec = specs.find((item) => item.url === url); if (spec && url !== current) onPick(spec); }}>
        {specs.map((spec) => <option key={spec.url} value={spec.url}>{spec.label}</option>)}
      </SearchSelect>
    </div>
  );
}
