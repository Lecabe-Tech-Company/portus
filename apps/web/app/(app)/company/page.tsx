'use client';

import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { toast } from 'react-toastify';
import type { CompanyRole, CompanyView } from '@plugway/shared';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDate, useApi } from '@/lib/hooks';

const ROLE_LABEL: Record<CompanyRole, string> = { owner: 'Dono', admin: 'Admin', member: 'Membro' };

export default function CompanyPage() {
  const { data, error, loading, reload } = useApi<CompanyView>('/company');
  const [company, setCompany] = useState<CompanyView | undefined>();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (data) {
      setCompany(data);
      setName(data.name);
    }
  }, [data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const saved = await api.patch<CompanyView>('/company', { name });
      setCompany(saved);
      setName(saved.name);
      toast.success('Nome da company salvo.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <>
      <PageHeader title="Company" description="A company é dona dos seus conectores, APIs, skills e credenciais de agente." />
      {error && !company ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading || !company ? (
        <div className="grid gap-3" role="status" aria-label="Carregando">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-24 w-full max-w-xl" />
        </div>
      ) : (
        <Panel>
          <PanelHead title="Dados da company" description="O nome aparece para quem participa da company.">
            <Badge variant="neutral">{ROLE_LABEL[company.role]}</Badge>
          </PanelHead>
          {company.can.rename_company ? (
            <form onSubmit={save} className="grid max-w-xl gap-4 py-5" noValidate>
              <FormField id="company-name" label="Nome da company" required error={errors.name} hint="De 1 a 80 caracteres. Só o dono altera.">
                <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              </FormField>
              <div className="flex justify-end">
                <Button type="submit" loading={saving} disabled={name.trim() === company.name}>Salvar nome</Button>
              </div>
            </form>
          ) : (
            <dl className="grid max-w-xl gap-1 py-5">
              <dt className="text-sm text-[var(--muted)]">Nome da company</dt>
              <dd className="flex items-center gap-2 break-words text-base font-medium text-[var(--title)]">
                <Building2 className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                {company.name}
              </dd>
              <dd className="mt-1 text-sm text-[var(--muted)]">Só o dono altera o nome da company.</dd>
            </dl>
          )}
          <p className="border-t border-[var(--border)] py-3 text-sm text-[var(--muted)]">Criada em {formatDate(company.createdAt)}.</p>
        </Panel>
      )}
    </>
  );
}
