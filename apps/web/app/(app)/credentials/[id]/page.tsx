'use client';

import { use } from 'react';
import { KeyRound } from 'lucide-react';
import { GrantForm } from '@/components/grant-form';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { Grant, InstallationSummary } from '@/lib/types';

export default function EditCredentialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const grants = useApi<Grant[]>('/grants');
  const installs = useApi<InstallationSummary[]>('/installations');
  const grant = grants.data?.find((g) => g.id === id && !g.revokedAt);
  const error = grants.error ?? installs.error;
  const ready = grants.data && installs.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={grant ? `Editar ${grant.name}` : 'Editar credencial'}
        description={
          grant?.type === 'oauth'
            ? `Conexão OAuth${grant.clientName ? ` · ${grant.clientName}` : ''}`
            : grant
              ? `Token ${grant.tokenPrefix}…`
              : undefined
        }
        breadcrumbs={[
          { label: 'Credenciais', href: '/credentials' },
          { label: grant?.name ?? 'Editar' },
        ]}
      />
      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            void grants.reload();
            void installs.reload();
          }}
        />
      )}
      {!error && !ready && <SkeletonRows count={8} />}
      {ready && !grant && (
        <EmptyState
          icon={KeyRound}
          title="Credencial não encontrada"
          description="Ela pode ter sido revogada ou não pertence a esta conta."
        />
      )}
      {ready && grant && <GrantForm key={grant.id} installations={installs.data!} grant={grant} />}
    </div>
  );
}
