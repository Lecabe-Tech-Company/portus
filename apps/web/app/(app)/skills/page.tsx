'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, SearchX } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { ImportDialog } from '@/components/skills/import-dialog';
import { FirstSkill, PendingPackages, ShelfSkeleton, SkillShelf } from '@/components/skills/skill-shelf';
import { useShelf } from '@/components/skills/use-shelf';
import { useSkillImport } from '@/components/skills/use-skill-import';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';

export default function SkillsPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const shelf = useShelf(query);
  const skillImport = useSkillImport((href) => {
    if (importing) return router.replace(href);
    // Terminou em segundo plano: avisa, sem tirar a pessoa de onde está.
    window.history.replaceState(null, '', '/skills');
    skillImport.reset();
    shelf.reload();
    toast.success('Pacote importado. Escolha o que publicar.', { onClick: () => router.push(href) });
  });

  // Chegar com uma importação no endereço abre o andamento dela.
  const { opened } = skillImport;
  useEffect(() => { if (opened) setImporting(true); }, [opened]);

  const nothing = !shelf.loading && !shelf.isEmpty && !shelf.skills.length && !shelf.pending.length;
  const openImport = () => setImporting(true);

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="Skills" description="Importe um pacote, publique a revisão e libere as Skills ou os plugins por conexão." search={<SearchField label="Buscar Skill" value={query} onChange={setQuery} shortcut />}>
        {/* Sem nenhum pacote, o convite no meio da tela já é a ação principal. */}
        {!shelf.isEmpty && <Button onClick={openImport}><Plus aria-hidden="true" />Importar Skill</Button>}
      </PageHeader>

      {skillImport.running && !importing && (
        <div role="status" className="mb-4 flex shrink-0 flex-wrap items-center gap-2 rounded-[var(--radius-card)] bg-[var(--tile)] px-4 py-2 text-[13px] text-[var(--title)]">
          <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">Importando {skillImport.source}</span>
          <Button variant="link" size="sm" onClick={openImport}>Acompanhar</Button>
        </div>
      )}

      {shelf.error && <ErrorState message={shelf.error} onRetry={shelf.reload} />}
      {shelf.loading && !shelf.error && <ShelfSkeleton />}
      {!shelf.loading && (
        <div className="flex flex-1 flex-col gap-6 lg:-mx-1 lg:-mb-6 lg:min-h-0 lg:overflow-y-auto lg:px-1 lg:pb-6 lg:pt-1 lg:[mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] lg:[scrollbar-width:thin]">
          {shelf.pending.length > 0 && <PendingPackages packages={shelf.pending} />}
          {shelf.skills.length > 0 && <SkillShelf skills={shelf.skills} resetKey={query} />}
          {shelf.isEmpty && <FirstSkill action={<Button size="lg" variant="secondary" className="bg-[var(--graphite)] text-[#F6F3EE] hover:bg-[#3A3733]" onClick={openImport}>Importar Skill</Button>} />}
          {nothing && <EmptyState icon={SearchX} title={query ? 'Nenhuma Skill encontrada' : 'Nenhuma Skill publicada'} description={query ? `Nada para “${query}”.` : undefined} action={query ? <Button variant="outline" onClick={() => setQuery('')}>Limpar busca</Button> : undefined} />}
        </div>
      )}
      <ImportDialog open={importing} onOpenChange={setImporting} data={skillImport} />
    </MotionConfig>
  );
}
