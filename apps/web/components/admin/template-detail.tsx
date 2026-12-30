'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { toast } from 'react-toastify';
import { OAuthClientDialog } from '@/components/admin/oauth-client-dialog';
import { ReviewDecision } from '@/components/admin/review-decision';
import { TEMPLATE_STATUS } from '@/components/admin/template-status';
import { ConnectorGuides, hasGuides } from '@/components/connector-guides';
import { ConnectorLogo, TemplateLogoDialog } from '@/components/connector-logo';
import { CopyButton } from '@/components/copy-button';
import { TRANSPORT_LABEL } from '@/components/status';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/hooks';
import type { Template } from '@/lib/types';

function facts(t: Template): [string, string][] {
  return [
    ['Enviado por', t.author ? [t.author.name, t.author.email].filter(Boolean).join(', ') : 'Plugway'],
    ['Enviado em', formatDate(t.createdAt)],
    ['Tipo', TRANSPORT_LABEL[t.transport]],
    ['Quem vê', t.visibility === 'private' ? 'Só quem enviou' : 'Todos, no catálogo'],
    ['Instalações', String(t.installCount)],
    ...(t.supersedesId ? [['Versão', 'Substitui outra já publicada'] as [string, string]] : []),
    ...(t.upstreamAuth === 'oauth' ? [['Entrada OAuth', t.hasStaticOAuthClient ? 'Com app do Plugway' : 'Sem app do Plugway'] as [string, string]] : []),
    ...(t.reviewNote ? [['Nota da revisão', t.reviewNote] as [string, string]] : []),
  ];
}

function deletionEffect(count: number) {
  if (!count) return 'O conector sai do catálogo para sempre.';
  return `O conector sai do catálogo e ${count === 1 ? '1 instalação para de funcionar e é removida' : `${count} instalações param de funcionar e são removidas`}. Não dá para desfazer.`;
}

/** Tudo que se confere antes de publicar: o que roda, o que pede e quem enviou. */
export function TemplateDetail({ template: t, onChanged }: { template: Template; onChanged: () => void }) {
  const [dialog, setDialog] = useState<'logo' | 'oauth' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { tone, label } = TEMPLATE_STATUS[t.status];
  const source = [t.packageRef ?? t.url ?? '', ...t.args].join(' ').trim();
  // Conector oficial vem do código: o servidor recusa qualquer mudança feita por aqui.
  const editable = !t.official;
  const reviewable = editable && t.transport !== 'builtin';

  async function remove() {
    if (!(await confirmAction({ title: `Excluir ${t.name}?`, description: deletionEffect(t.installCount), destructive: true, confirmLabel: 'Excluir' }))) return;
    setDeleting(true);
    try {
      await api.del(`/admin/templates/${t.id}`);
      toast.success(`${t.name} excluído.`);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
      setDeleting(false);
    }
  }

  const finish = () => { setDialog(null); onChanged(); };
  return (
    <div className="grid gap-6 [overflow-wrap:anywhere]">
      <div>
        <div className="flex items-start justify-between gap-3">
          <ConnectorLogo logoUrl={t.logoUrl} name={t.name} transport={t.transport} size="lg" className={t.logoUrl ? undefined : 'bg-[var(--background)]'} />
          <StatusBadge tone={tone} label={label} />
        </div>
        <h2 className="mt-3 text-[24px] leading-8 text-[var(--title)]">{t.name}</h2>
        <p className="code-block text-[var(--muted)]">{t.slug}</p>
        {t.description && <p className="mt-2 text-[14px]">{t.description}</p>}
      </div>

      {source && (
        <div>
          <h3 className="text-[13px] font-[475] text-[var(--muted)]">{t.packageRef ? 'Pacote e versão que rodam' : 'Endereço que recebe as chamadas'}</h3>
          <div className="mt-1 flex items-start gap-2 rounded-[var(--radius-control)] bg-[var(--background)] p-2 pl-3">
            <code className="code-block min-w-0 flex-1 py-1 text-[var(--title)]">{source}</code>
            <CopyButton value={source} />
          </div>
        </div>
      )}

      {t.configSchema.length > 0 && (
        <div>
          <h3 className="text-[13px] font-[475] text-[var(--muted)]">O que pede para configurar</h3>
          <ul className="mt-1 divide-y divide-[var(--border)]">
            {t.configSchema.map((field) => (
              <li key={field.key} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2">
                <code className="code-block text-[var(--title)]">{field.name || field.key}</code>
                <span className="text-[13px] text-[var(--muted)]">{field.target}{field.secret ? ', segredo' : ''}{field.required ? ', obrigatório' : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="divide-y divide-[var(--border)] border-y border-[var(--border)] text-[13px]">
        {facts(t).map(([term, value]) => (
          <div key={term} className="flex justify-between gap-6 py-2">
            <dt className="shrink-0 text-[var(--muted)]">{term}</dt>
            <dd className="min-w-0 text-right text-[var(--title)]">{value}</dd>
          </div>
        ))}
      </dl>

      {hasGuides(t) && (
        <details className="group">
          <summary className="flex min-h-10 list-none items-center gap-2 text-[14px] font-[475] text-[var(--accent-strong)] [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" /> Ver guias e vídeo
          </summary>
          <div className="mt-2"><ConnectorGuides name={t.name} setupGuide={t.setupGuide} usageGuide={t.usageGuide} videoUrl={t.videoUrl} /></div>
        </details>
      )}

      {editable ? (
        <div className="-ml-3 flex flex-wrap gap-1 pointer-coarse:[&>button]:h-10">
          <Button variant="ghost" size="sm" onClick={() => setDialog('logo')}>Trocar logo</Button>
          {t.upstreamAuth === 'oauth' && <Button variant="ghost" size="sm" onClick={() => setDialog('oauth')}>App OAuth</Button>}
          {reviewable && <Button variant="ghost" size="sm" loading={deleting} onClick={remove} className="text-[var(--danger)] hover:text-[var(--danger)]">Excluir</Button>}
        </div>
      ) : (
        <p className="text-[13px] text-[var(--muted)]">Conector oficial: nome, logo e acesso vêm do código do Plugway e não mudam por aqui.</p>
      )}

      {reviewable && (
        // No computador a decisão fica sempre à vista, no pé do painel, enquanto o resto rola.
        <div className="border-t border-[var(--border)] pt-4 lg:sticky lg:-bottom-6 lg:-mx-6 lg:-mb-6 lg:bg-[var(--tile)] lg:p-6 lg:pt-4">
          <ReviewDecision key={`${t.id}-${t.status}`} template={t} onDone={onChanged} />
        </div>
      )}

      {dialog === 'oauth' && <OAuthClientDialog template={t} onClose={() => setDialog(null)} onDone={finish} />}
      {dialog === 'logo' && <TemplateLogoDialog template={t} onClose={() => setDialog(null)} onSaved={finish} />}
    </div>
  );
}
