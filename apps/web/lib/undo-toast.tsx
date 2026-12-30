'use client';

import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';

const VISIBLE_FOR = 6000;
// O estilo da biblioteca é carregado depois do nosso e vence sem o importante.
const SURFACE = 'bg-[var(--surface)]! text-[var(--text)]! font-sans! rounded-[var(--radius-card)]!';

/** O prazo é contado aqui: o da biblioteca depende de uma animação, que "reduzir movimento" encerra na hora. Para enquanto há ponteiro ou foco. */
function UndoToast({ text, onUndo, close }: { text: string; onUndo: () => void; close: () => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(close, VISIBLE_FOR);
    return () => clearTimeout(timer);
  }, [held, text, close]);
  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-3"
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
      <Button type="button" variant="link" className="shrink-0" onClick={() => { close(); onUndo(); }}>Desfazer</Button>
    </div>
  );
}

/** Aviso curto com desfazer, à esquerda, para não cobrir as chaves nem as ações do painel. Um `id` por assunto: a mudança seguinte troca o texto em vez de empilhar avisos. */
export function undoToast(id: string, text: string, onUndo: () => void) {
  const close = () => toast.dismiss(id);
  const render = <UndoToast text={text} onUndo={onUndo} close={close} />;
  if (toast.isActive(id)) toast.update(id, { render });
  else toast(render, { toastId: id, autoClose: false, position: 'bottom-left', className: SURFACE });
}
