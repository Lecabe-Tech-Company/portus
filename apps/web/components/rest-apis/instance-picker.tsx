import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '@/components/ui/button';
import { controlClasses } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { ApiInstance } from './model';

/** Celular: anda pela rua uma fachada por vez, por setas ou pela lista do aparelho. */
export function InstancePicker({ instances, current, onChange }: { instances: ApiInstance[]; current: ApiInstance; onChange: (id: string) => void }) {
  const at = instances.indexOf(current);
  const walk = (step: number) => onChange(instances[(at + step + instances.length) % instances.length].id);
  return (
    <div role="group" aria-label="Escolher a instância" className="mt-4 flex items-center gap-2">
      <IconButton variant="outline" className="size-10" aria-label="Instância anterior" onClick={() => walk(-1)}><ChevronLeft /></IconButton>
      <select aria-label="Instância" value={current.id} onChange={(event) => onChange(event.target.value)} className={cn(controlClasses, 'h-10 min-w-0 flex-1 px-2')}>
        {instances.map((instance) => <option key={instance.id} value={instance.id}>{instance.label}</option>)}
      </select>
      <IconButton variant="outline" className="size-10" aria-label="Próxima instância" onClick={() => walk(1)}><ChevronRight /></IconButton>
      <span className="tabular shrink-0 text-[13px] text-[var(--muted)]">{at + 1} de {instances.length}</span>
    </div>
  );
}
