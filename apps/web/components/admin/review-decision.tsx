'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import type { Template } from '@/lib/types';

const DECISIONS = {
  approve: { ask: 'Aprovar', confirm: 'Aprovar conector', done: 'aprovado', effect: 'O conector entra no catálogo e pode ser instalado.' },
  reject: { ask: 'Recusar', confirm: 'Recusar conector', done: 'recusado', effect: 'O conector não aparece no catálogo. Quem enviou lê o motivo.' },
};
type Decision = keyof typeof DECISIONS;

/** Decide no próprio detalhe, com o pacote à vista. Recusar exige motivo; aprovar aceita uma nota. */
export function ReviewDecision({ template, onDone }: { template: Template; onDone: () => void }) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  // O formulário é mais alto que os botões que ele substitui: traz o resto para a vista.
  useEffect(() => {
    if (!decision) return;
    form.current?.querySelector('textarea')?.focus({ preventScroll: true });
    form.current?.scrollIntoView({ block: 'nearest' });
  }, [decision]);

  if (!decision) {
    return (
      <div className="flex flex-wrap gap-2">
        {template.status !== 'rejected' && <Button size="lg" variant="outline" onClick={() => setDecision('reject')}>Recusar</Button>}
        {template.status !== 'approved' && <Button size="lg" onClick={() => setDecision('approve')} className="flex-1">Aprovar</Button>}
      </div>
    );
  }

  const { confirm, done, effect } = DECISIONS[decision];
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/admin/templates/${template.id}/${decision}`, { note: note.trim() || undefined });
      toast.success(`${template.name} ${done}.`);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <form ref={form} onSubmit={submit} className="motion-safe:animate-[fade-in_160ms_ease-out]">
      <p className="mb-3 text-[14px] text-[var(--title)]">{effect}</p>
      <FormField id="note" label="Nota para quem enviou" required={decision === 'reject'} optional={decision === 'approve'}>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </FormField>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="lg" variant="ghost" onClick={() => setDecision(null)}>Voltar</Button>
        <Button type="submit" size="lg" variant={decision === 'reject' ? 'destructive' : 'default'} loading={busy} disabled={decision === 'reject' && !note.trim()} className="flex-1">{confirm}</Button>
      </div>
    </form>
  );
}
