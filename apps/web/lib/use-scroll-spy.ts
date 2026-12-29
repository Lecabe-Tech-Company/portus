'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';

/** Distância do topo em que uma seção passa a ser a atual. */
const LINE = 120;

/**
 * Leva a seção ao topo da área que rola. `scrollIntoView` não serve com `root`: ele também desloca os
 * contêineres de fora, como o fundo do painel, que tem um desenho maior que a janela.
 */
export function revealSection(id: string, root: HTMLElement | null, behavior: ScrollBehavior = 'auto') {
  const section = document.getElementById(id);
  if (!section) return;
  if (!root) return section.scrollIntoView({ behavior, block: 'start' });
  root.scrollTo({ top: root.scrollTop + section.getBoundingClientRect().top - root.getBoundingClientRect().top, behavior });
}

/**
 * Diz qual seção está sendo lida e leva até outra. `root` é a área que rola; sem ele, vale a janela.
 * Cada rolagem custa O(seções), no máximo uma vez por quadro.
 */
export function useScrollSpy(ids: readonly string[], root?: RefObject<HTMLElement | null>) {
  const [active, setActive] = useState(ids[0]);
  const key = ids.join(' ');

  useEffect(() => {
    const scroller = root?.current ?? null;
    const sections = key.split(' ');
    let frame = 0;
    const update = () => {
      frame = 0;
      const area = scroller ?? document.documentElement;
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const atEnd = area.scrollTop > 0 && area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
      const reached = sections.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) - top <= LINE);
      setActive((atEnd ? sections.at(-1) : reached.at(-1)) ?? sections[0]);
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    const target: HTMLElement | Window = scroller ?? window;
    update();
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [key, root]);

  const go = useCallback((id: string) => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    revealSection(id, root?.current ?? null, still ? 'auto' : 'smooth');
    window.history.replaceState(window.history.state, '', `#${id}`);
  }, [root]);

  return { active, go };
}
