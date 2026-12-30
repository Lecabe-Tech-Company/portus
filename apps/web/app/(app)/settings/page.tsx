'use client';

import { useEffect, useRef } from 'react';
import { Database, ShieldCheck, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { SectionIndex, type IndexItem } from '@/components/section-index';
import { DeleteAccount, ExportData } from '@/components/settings/account-data';
import { MfaSetting } from '@/components/settings/mfa';
import { PasswordSetting } from '@/components/settings/password';
import { Appearance, ProfileForm } from '@/components/settings/profile';
import { Chapter } from '@/components/settings/section';
import { Sessions } from '@/components/settings/sessions';
import { revealSection, useScrollSpy } from '@/lib/use-scroll-spy';

const CHAPTERS: IndexItem[] = [
  { id: 'perfil', label: 'Perfil', icon: UserRound },
  { id: 'seguranca', label: 'Segurança', icon: ShieldCheck },
  { id: 'dados', label: 'Dados e conta', icon: Database },
];
const CHAPTER_IDS = CHAPTERS.map((chapter) => chapter.id);

export default function SettingsPage() {
  const scroller = useRef<HTMLDivElement>(null);
  const { active, go } = useScrollSpy(CHAPTER_IDS, scroller);

  // A conta carrega depois do endereço: o navegador já procurou a âncora antes de ela existir.
  useEffect(() => {
    const open = () => {
      const id = window.location.hash.slice(1);
      if (!id) return;
      revealSection(id, scroller.current);
      document.getElementById(id)?.focus({ preventScroll: true });
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  return (
    <>
      <PageHeader title="Configurações" />
      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-16">
        <SectionIndex items={CHAPTERS} active={active} onPick={go} className="shrink-0 max-lg:-mx-4 max-lg:px-4 lg:w-52 lg:pt-4" />
        <div ref={scroller} className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin] lg:pr-4">
          <div className="max-w-[760px] lg:pt-4">
            <Chapter id="perfil" title="Perfil">
              <ProfileForm />
              <Appearance />
            </Chapter>
            <Chapter id="seguranca" title="Segurança">
              <PasswordSetting />
              <MfaSetting />
              <Sessions />
            </Chapter>
            {/* Altura mínima para o último capítulo também chegar ao topo quando escolhido no índice. */}
            <Chapter id="dados" title="Dados e conta" className="lg:min-h-[calc(100dvh-104px)]">
              <ExportData />
              <DeleteAccount />
            </Chapter>
          </div>
        </div>
      </div>
    </>
  );
}
