'use client';

import { Button } from '@/components/ui/button';

/** Primeira visita: mostra a referência no lugar onde ela vai ser usada. */
export function FirstValue({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="max-w-[640px] py-6 lg:py-12">
      <p className="ink mb-8 rounded-[var(--radius-card)] px-6 py-4 font-mono text-[14px] leading-6 [overflow-wrap:anywhere]" aria-hidden="true">
        <span className="text-[#A8A39B]">Authorization:</span> Bearer <span className="text-[var(--copper)]">{'{{secrets.OMIE_TOKEN}}'}</span>
      </p>
      <h2 className="text-[32px] leading-10 text-[var(--title)] [text-wrap:balance] max-sm:text-[24px] max-sm:leading-8">Guarde uma vez, use em todas as APIs</h2>
      <p className="mt-3 text-[16px] leading-6">Senhas e chaves ficam cifradas e nunca mais aparecem na tela. Você escreve o nome no endpoint, e o Plugway troca pelo valor na hora da chamada.</p>
      <Button type="button" size="lg" className="mt-6" onClick={onCreate}>Guardar o primeiro valor</Button>
    </section>
  );
}
