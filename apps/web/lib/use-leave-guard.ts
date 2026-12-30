'use client';

import { useEffect } from 'react';
import { confirmAction } from '@/components/ui/confirm-dialog';

/** Pergunta antes de sair da página com algo por salvar: fechar ou recarregar a aba e links internos. */
export function useLeaveGuard(active: boolean, description: string) {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmAction({ title: 'Sair desta página?', description, confirmLabel: 'Sair assim mesmo', cancelLabel: 'Ficar', destructive: true }).then((ok) => {
        if (!ok) return;
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.location.assign(url.href);
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [active, description]);
}
