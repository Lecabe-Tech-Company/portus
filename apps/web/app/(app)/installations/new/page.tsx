'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { SearchX } from 'lucide-react';
import type { ConnectTarget } from '@/components/connect/connect-model';
import { ConnectScreen } from '@/components/connect/connect-screen';
import { ConnectSkeleton } from '@/components/connect/connect-skeleton';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { useApi } from '@/lib/hooks';
import type { InstallationDetail, Template } from '@/lib/types';

const BACK = { label: 'Conectores', href: '/installations' };

/** `?template=` conecta um item do catálogo; `?installation=` refaz o acesso de um conector que já existe. */
function ConnectRoute() {
  const router = useRouter();
  const params = useSearchParams();
  const templateId = params.get('template');
  const installationId = params.get('installation');
  // Links antigos usavam ?source=remote para conectar por URL.
  const redirect = params.get('source') === 'remote' ? '/installations/remote' : templateId || installationId ? null : '/installations';

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  const catalog = useApi<Template[]>(!redirect && !installationId ? '/catalog' : null);
  const installation = useApi<InstallationDetail>(!redirect && installationId ? `/installations/${installationId}` : null);
  const { error, loading, reload } = installationId ? installation : catalog;

  const template = catalog.data?.find((item) => item.id === templateId);
  const target = useMemo<ConnectTarget | null>(() => {
    if (installation.data) return { kind: 'installed', inst: installation.data };
    return template ? { kind: 'catalog', template } : null;
  }, [installation.data, template]);

  if (target) return <ConnectScreen key={installationId ?? templateId} target={target} reload={installationId ? installation.reload : undefined} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={<span className="sr-only">Conectar</span>} back={BACK} />
      {error && <ErrorState message={error} onRetry={reload} />}
      {(loading || redirect) && !error && <ConnectSkeleton />}
      {!loading && !error && !redirect && (
        <EmptyState icon={SearchX} title="Conector não encontrado" description="Ele saiu do catálogo ou o link está incompleto." action={<Button asChild><Link href="/installations">Ver conectores</Link></Button>} />
      )}
    </div>
  );
}

export default function ConnectPage() {
  return (
    <Suspense fallback={<ConnectSkeleton />}>
      <ConnectRoute />
    </Suspense>
  );
}
