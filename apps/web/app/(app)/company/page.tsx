'use client';

import { useEffect, useRef, useState } from 'react';
import { Building2 } from 'lucide-react';
import { toast } from 'react-toastify';
import type { CompanyRole, CompanyView } from '@plugway/shared';
// O fonte, não o dist: o pacote compilado é CommonJS e o webpack do Next em desenvolvimento não o carrega em tempo de execução.
import { checkCompanyName } from '@plugway/shared/src/company';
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
  const { data: company, error, loading, reload, setData: setCompany } = useApi<CompanyView>('/company');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [focusTick, setFocusTick] = useState(0);
  const [alertError, setAlertError] = useState(false);
  const draft = useRef('');
  const seeded = useRef(false);

  // O campo parte do nome salvo uma única vez; depois o que a pessoa digita é dela, mesmo durante um salvamento.
  useEffect(() => {
    if (company && !seeded.current) {
      seeded.current = true;
      draft.current = company.name;
      setName(company.name);
    }
  }, [company]);

  // O erro pertence ao texto que o gerou: qualquer edição o apaga, inclusive voltar ao nome salvo.
  function edit(value: string) {
    draft.current = value;
    setName(value);
    setErrors({});
  }

  // Um só anúncio por erro: com o foco já no campo (Enter) o alerta anuncia; vindo do botão, o foco volta ao campo
  // e o leitor de tela lê o erro como descrição dele, sem alerta, para não repetir.
  function showFieldError(message: string) {
    const inField = document.activeElement?.id === 'company-name';
    setErrors({ name: message });
    setAlertError(inField);
    if (!inField) setFocusTick((n) => n + 1);
  }

  // O foco vai depois da renderização, quando o erro já está no DOM.
  useEffect(() => {
    if (focusTick > 0) document.getElementById('company-name')?.focus();
  }, [focusTick]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const checked = checkCompanyName(name);
    if (!checked.ok) return showFieldError(checked.message);
    const sent = name;
    setSaving(true);
    setErrors({});
    try {
      const saved = await api.patch<CompanyView>('/company', { name: checked.name });
      setCompany(saved);
      if (draft.current === sent) edit(saved.name);
      toast.success('Nome da company salvo.');
    } catch (err) {
      const fields = fieldErrors(err);
      if (!fields.name) toast.error(errorMessage(err));
      else if (draft.current === sent) showFieldError(fields.name);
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
              <FormField id="company-name" label="Nome da company" required error={errors.name} announce={alertError} hint="De 1 a 80 caracteres. Só o dono altera.">
                <Input value={name} onChange={(e) => edit(e.target.value)} autoComplete="off" />
              </FormField>
              <div className="flex justify-end">
                <Button type="submit" loading={saving} disabled={name.trim() === company.name}>Salvar nome</Button>
              </div>
            </form>
          ) : (
            <dl className="grid max-w-xl grid-cols-[minmax(0,1fr)] gap-1 py-5">
              <dt className="text-sm text-[var(--muted)]">Nome da company</dt>
              <dd className="flex min-w-0 items-start gap-2 text-base font-medium text-[var(--title)]">
                <Building2 className="mt-1 size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">{company.name}</span>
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
