'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Unplug } from 'lucide-react';
import { Logo } from '@/components/brand';
import { ConsentForm } from '@/components/consent/consent-form';
import { Meeting } from '@/components/consent/meeting';
import { useConsentRequest } from '@/components/consent/use-consent-request';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

function ConsentSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className="grid gap-6">
      <div className="grid grid-cols-2 gap-10 sm:gap-40">
        <Skeleton className="h-36 rounded-3xl sm:h-[160px]" />
        <Skeleton className="h-36 rounded-3xl sm:h-[160px]" />
      </div>
      <Skeleton className="mx-auto h-10 w-2/3" />
      <div className="grid gap-2 sm:grid-cols-2 sm:gap-4">
        <Skeleton className="h-24 rounded-[var(--radius-tile)]" />
        <Skeleton className="h-24 rounded-[var(--radius-tile)]" />
      </div>
    </div>
  );
}

function Consent({ id }: { id: string }) {
  const { request, email, error, sending, done, decide } = useConsentRequest(id);

  if (!request) {
    if (!error) return <ConsentSkeleton />;
    return (
      <div role="alert">
        <EmptyState icon={Unplug} title="Não dá para continuar" description={error} action={<Button variant="outline" asChild><Link href="/dashboard">Abrir o Plugway</Link></Button>} />
      </div>
    );
  }

  const { clientName } = request;
  const redirectHost = request.redirectHost || 'aplicativo neste computador';
  const text = {
    asking: { title: `${clientName} quer usar o seu Plugway`, detail: 'O agente entra com a sua conta e só enxerga o que você liberar aqui.' },
    approved: { title: `Pronto, ${clientName} está conectado`, detail: 'Você já pode voltar para o agente.' },
    denied: { title: 'Nada foi liberado', detail: `${clientName} continua sem acesso ao seu Plugway.` },
  };
  const outcome = done === 'approve' ? 'approved' : done === 'deny' ? 'denied' : 'asking';
  return (
    <>
      <Meeting clientName={clientName} redirectHost={redirectHost} email={email} outcome={outcome} />
      <div role={done ? 'status' : undefined} className="mt-6 text-center">
        <h1 className="text-balance text-[24px] leading-8 text-[var(--title)] [overflow-wrap:anywhere] sm:text-[32px] sm:leading-10">{text[outcome].title}</h1>
        <p className="mt-2 text-[15px] leading-6">{text[outcome].detail}</p>
      </div>
      {!done && <ConsentForm request={{ ...request, redirectHost }} error={error} sending={sending} onDecide={decide} />}
    </>
  );
}

function CurrentConsent() {
  const id = useSearchParams().get('req') ?? '';
  // Outro pedido na mesma aba começa do zero.
  return <Consent key={id} id={id} />;
}

export default function ConsentPage() {
  return (
    // `clip` em vez de `hidden`: o desenho do fundo passa da borda e não pode virar área de rolagem.
    <div className="watermark flex min-h-dvh flex-col items-center overflow-clip! px-4 py-6 [@media(max-height:760px)]:py-4">
      <Logo href={null} />
      <main className="grid w-full max-w-[960px] flex-1 items-center py-6 [@media(max-height:760px)]:py-3">
        <div className="min-w-0">
          <Suspense fallback={<ConsentSkeleton />}><CurrentConsent /></Suspense>
        </div>
      </main>
    </div>
  );
}
