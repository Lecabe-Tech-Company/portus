'use client';

import { ShieldCheck } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { confirmAction } from '@/components/ui/confirm-dialog';

/** Acesso de administração do Plugway pelo agente. Só para admins, e ligar pede confirmação. */
export function AdminToolsRow({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  async function toggle(on: boolean) {
    if (on && !(await confirmAction({
      title: 'Liberar a administração do Plugway?',
      description: 'O agente passa a publicar e moderar conectores, importar APIs e gerenciar endpoints. Ligue só em agentes de confiança.',
      confirmLabel: 'Liberar',
    }))) return;
    onChange(on);
  }
  return (
    <li className="flex min-h-11 items-center gap-2 py-1 lg:min-h-9">
      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[var(--surface-muted)] lg:bg-[var(--background)]"><ShieldCheck className="size-3.5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1 px-1">
        <span className="font-[475]">Administração do Plugway</span> <span className="ml-1 text-[var(--muted)]">Só para admins</span>
      </span>
      <Switch aria-label="Administração do Plugway" checked={checked} onCheckedChange={(on) => void toggle(on)} />
    </li>
  );
}
