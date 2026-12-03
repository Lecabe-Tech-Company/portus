'use client';

import { GrantForm } from '@/components/grant-form';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { InstallationSummary } from '@/lib/types';

export default function NewCredentialPage() {
  const installs = useApi<InstallationSummary[]>('/installations');
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Nova credencial"
        breadcrumbs={[
          { label: 'Credenciais', href: '/credentials' },
          { label: 'Nova credencial' },
        ]}
        description="Defina nome, expiração e conecte apenas os conectores, ferramentas e endpoints que o agente poderá utilizar."
      />
      {installs.error && <ErrorState message={installs.error} onRetry={installs.reload} />}
      {installs.loading && <SkeletonRows count={8} />}
      {installs.data && <GrantForm installations={installs.data} grant={null} />}
    </div>
  );
}
