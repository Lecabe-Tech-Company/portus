'use client';

import { GrantForm } from '@/components/grant-form';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { InstallationSummary } from '@/lib/types';

export default function NewCredentialPage() {
  const installs = useApi<InstallationSummary[]>('/installations');
  return (
    <>
      <PageHeader
        title="Novo token"
        back={{ label: 'Credenciais', href: '/credentials' }}
      />
      {installs.error && <ErrorState message={installs.error} onRetry={installs.reload} />}
      {installs.loading && <Skeleton className="h-80 w-full" />}
      {installs.data && <GrantForm installations={installs.data} grant={null} />}
    </>
  );
}
