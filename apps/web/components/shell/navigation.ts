import {
  Activity,
  BookOpen,
  Braces,
  Building2,
  KeyRound,
  Library,
  LayoutDashboard,
  LockKeyhole,
  Plug,
  Settings,
  ShieldCheck,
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

const monitoring: NavLink = { href: '/monitoring', label: 'Monitoramento', icon: Activity };

const connectors: NavPanel = {
  id: 'connectors',
  label: 'Conectores',
  icon: Plug,
  groups: [
    {
      label: 'Tipo',
      items: [
        { href: '/installations', label: 'Conectores MCP', icon: Plug },
        { href: '/endpoints', label: 'Conectores de API', icon: Braces },
      ],
    },
    {
      label: 'Acesso',
      items: [
        { href: '/credentials', label: 'Conexões', icon: KeyRound },
        { href: '/stored-values', label: 'Segredos e variáveis', icon: LockKeyhole },
      ],
    },
  ],
};

export function navigationFor(user: Pick<Me, 'role'>): NavSection[] {
  const sections: NavSection[] = [
    { entries: [overview, monitoring] },
    { label: 'Conectar', entries: [connectors, skills] },
    { label: 'Administrar', entries: [{ href: '/settings', label: 'Configurações', icon: Settings }, { href: '/company', label: 'Company', icon: Building2 }, { href: '/guides', label: 'Guias', icon: BookOpen }] },
  ];
  if (user.role === 'admin') {
    sections.push({ label: 'Só a administração vê', entries: [{ href: '/admin', label: 'Operação', icon: ShieldCheck }] });
  }
  return sections;
}

/** Atalhos da barra de baixo no celular: levam direto à página principal de cada assunto. */
export const SHORTCUTS: (NavLink & { panel?: NavPanel })[] = [
  { ...overview, label: 'Início' },
  { href: '/installations', label: 'Conectores', icon: Plug, panel: connectors },
  skills,
  { ...monitoring, label: 'Monitorar' },
];

export const isCurrent = (pathname: string, link: NavLink) => pathname === link.href || pathname.startsWith(`${link.href}/`);

export const isPanelCurrent = (pathname: string, panel: NavPanel) =>
  panel.groups.some((group) => group.items.some((item) => isCurrent(pathname, item)));
