import {
  Activity,
  Braces,
  ChartSpline,
  Coins,
  KeyRound,
  Library,
  LayoutDashboard,
  LockKeyhole,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Store,
  type LucideIcon,
} from 'lucide-react';
import type { Me } from '@/lib/types';

export interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Item que abre a segunda barra, para escolher entre páginas de um mesmo assunto. */
export interface NavPanel {
  id: string;
  label: string;
  icon: LucideIcon;
  groups: { label: string; items: NavLink[] }[];
}

export type NavEntry = NavLink | NavPanel;
export interface NavSection {
  label?: string;
  entries: NavEntry[];
}

export const isPanel = (entry: NavEntry): entry is NavPanel => 'groups' in entry;

const overview: NavLink = { href: '/dashboard', label: 'Visão geral', icon: LayoutDashboard };
const skills: NavLink = { href: '/skills', label: 'Skills', icon: Library };

const monitoring: NavPanel = {
  id: 'monitoring',
  label: 'Monitoramento',
  icon: Activity,
  groups: [
    {
      label: 'O que os agentes fizeram',
      items: [
        { href: '/logs', label: 'Chamadas', icon: ScrollText },
        { href: '/usage', label: 'Uso', icon: ChartSpline },
        { href: '/tokens', label: 'Tokens', icon: Coins },
      ],
    },
  ],
};

const connectors: NavPanel = {
  id: 'connectors',
  label: 'Conectores',
  icon: Plug,
  groups: [
    {
      label: 'Tipo',
      items: [
        { href: '/installations', label: 'Meus conectores', icon: Plug },
        { href: '/endpoints', label: 'APIs', icon: Braces },
        { href: '/catalog', label: 'Marketplace', icon: Store },
      ],
    },
    {
      label: 'Acesso',
      items: [
        { href: '/credentials', label: 'Credenciais', icon: KeyRound },
        { href: '/stored-values', label: 'Segredos e variáveis', icon: LockKeyhole },
      ],
    },
  ],
};

export function navigationFor(user: Pick<Me, 'role'>): NavSection[] {
  const sections: NavSection[] = [
    { entries: [overview, monitoring] },
    { label: 'Conectar', entries: [connectors, skills] },
    { label: 'Administrar', entries: [{ href: '/settings', label: 'Configurações', icon: Settings }] },
  ];
  if (user.role === 'admin') {
    sections.push({ label: 'Plataforma', entries: [{ href: '/admin', label: 'Admin', icon: ShieldCheck }] });
  }
  return sections;
}

/** Atalhos da barra de baixo no celular: levam direto à página principal de cada assunto. */
export const SHORTCUTS: (NavLink & { panel?: NavPanel })[] = [
  { ...overview, label: 'Início' },
  { href: '/installations', label: 'Conectores', icon: Plug, panel: connectors },
  skills,
  { href: '/usage', label: 'Monitorar', icon: Activity, panel: monitoring },
];

export const isCurrent = (pathname: string, link: NavLink) => pathname === link.href || pathname.startsWith(`${link.href}/`);

export const isPanelCurrent = (pathname: string, panel: NavPanel) =>
  panel.groups.some((group) => group.items.some((item) => isCurrent(pathname, item)));
