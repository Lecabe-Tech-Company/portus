'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { MobileSectionTabs, useMobileSections } from '@/components/mobile-sections';
import { SkillPicker } from '@/components/skill-picker';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { SkeletonRows } from '@/components/ui/skeleton';
import { ApiError, api, errorMessage } from '@/lib/api';
import { formatDate, useApi } from '@/lib/hooks';
import type { CompatibilityCheck, PackageDetail, SkillRevision } from '@/lib/skill-packages';

const outcomes = {passed: 'Confirmado', failed: 'Falhou', limited: 'Com limitação'};
const clients = {codex: 'Codex', 'claude-code': 'Claude Code'};

function revisionLabel(revision: string) {
  return revision.replace(/^([a-f0-9]{12})[a-f0-9]{28}-([a-f0-9]{12})[a-f0-9]{52}/, '$1 · pacote $2');
}

function Evidence({revision, reload}: { revision: SkillRevision; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [client, setClient] = useState<CompatibilityCheck['client']>('codex');
  const [status, setStatus] = useState<CompatibilityCheck['status']>('passed');
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setBusy(true);
    try {
      await api.post('/skills/revisions/' + revision.id + '/checks', {...Object.fromEntries(data), client, status, platform: 'win32-x64'});
      await reload();
      form.reset();
      toast.success('Teste registrado nesta revisão.');
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <section className="grid gap-3">
    <h2 className="text-[13.5px] font-semibold text-[var(--title)]">Compatibilidade desta revisão</h2>
    <div className="grid gap-3">{(['codex', 'claude-code'] as const).map(key => {
      const checks = revision.checks.filter(check => check.client === key);
      return <section key={key} className="border-t border-[var(--border)] pt-3">
        <h3 className="font-semibold">{clients[key]}</h3>
        {checks.length === 0 && <p className="text-sm text-[var(--muted)]">Ainda não testada.</p>}
        {checks.map(check => <div key={check.id} className="mt-3 break-words text-sm">
          <p><strong>{outcomes[check.status]}</strong> · {check.action}</p>
          <p>{check.evidence}</p>
          <p className="text-[var(--muted)]">{check.clientVersion} · {check.platform} · {formatDate(check.createdAt)}{check.installer ? ' · ' + check.installer : ''}</p>
        </div>)}
      </section>;
    })}</div>
    <details>
      <summary className="cursor-pointer font-medium">Registrar teste em Windows x64</summary>
      <form onSubmit={save} className="mt-3 grid gap-3">
        <FormField id="client" label="Cliente"><SearchSelect value={client} onValueChange={v => setClient(v as typeof client)}><option value="codex">Codex</option><option value="claude-code">Claude Code</option></SearchSelect></FormField>
        <FormField id="version" label="Versão do cliente"><Input name="clientVersion" required /></FormField>
        <FormField id="action" label="Ação testada"><Input name="action" required placeholder="Gerar um plano no projeto" /></FormField>
        <FormField id="outcome" label="Resultado"><SearchSelect value={status} onValueChange={v => setStatus(v as typeof status)}>{Object.entries(outcomes).map(([v,label]) => <option key={v} value={v}>{label}</option>)}</SearchSelect></FormField>
        <FormField id="installer" label="Instalador utilizado" optional><Input name="installer" /></FormField>
        <FormField id="evidence" label="O que aconteceu"><Input name="evidence" required placeholder="Arquivo gerado, saída observada ou limitação" /></FormField>
        {error && <ErrorState message={error} />}
        <Button className="justify-self-start" loading={busy}>Salvar teste</Button>
      </form>
    </details>
  </section>;
}

function RevisionView({pkg, revision, reload}: {pkg: PackageDetail; revision: SkillRevision; reload: () => Promise<void>}) {
  const plugins = pkg.sourceKey.startsWith('plugin:');
  const [ids, setIds] = useState<string[]>(() => {
    if (revision.publishedAt) return revision.selectedSkillIds;
    const published = pkg.revisions.find(r => r.id === pkg.publishedRevisionId);
    const selected = new Set(published?.selectedSkillIds);
    return revision.skills.filter(skill => selected.has(skill.id)).map(skill => skill.id);
  });
  const sections = useMobileSections(['skills', 'publicar'] as const);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const repeatedNames = new Set(revision.skills.map(skill => skill.name)).size < revision.skills.length;
  const byKey = new Map(revision.skills.map(skill => [skill.key, skill]));
  const selected = new Set(ids);
  const selectedSkills = revision.skills.filter(skill => selected.has(skill.id));
  const unavailable = new Set(revision.skills.flatMap(skill => skill.dependencies.filter(key => !byKey.has(key))));
  for (let previousSize = -1; unavailable.size > 0 && previousSize !== unavailable.size;) {
    previousSize = unavailable.size;
    for (const skill of revision.skills) {
      if (skill.dependencies.some(key => unavailable.has(key))) unavailable.add(skill.key);
    }
  }
  const unresolved = selectedSkills.filter(skill => unavailable.has(skill.key));
  const required = new Set(selectedSkills.flatMap(skill => skill.dependencies));
  const missing = revision.skills.filter(skill => required.has(skill.key) && !selected.has(skill.id) && !unavailable.has(skill.key));
  async function publish() {
    setBusy(true); setError(''); setConflict(false);
    try {
      await api.post('/skills/packages/' + pkg.id + '/publish', {revisionId: revision.id, skillIds: ids, expectedRevisionId: pkg.publishedRevisionId, expectedPublicationVersion: pkg.publicationVersion});
      await reload();
      toast.success('Seleção publicada. Gerencie o acesso em Credenciais.');
    } catch (cause) {
      setError(errorMessage(cause));
      setConflict(cause instanceof ApiError && cause.status === 409);
    } finally { setBusy(false); }
  }
  // UX-01: seletor ocupa a altura; publicar, avisos, compatibilidade e origem ficam na coluna lateral.
  // No celular, seletor e publicação ficam em abas: cada um usa a tela toda.
  return <div className="flex min-h-0 flex-1 flex-col">
    <MobileSectionTabs {...sections} labels={{ skills: `${plugins ? 'Plugins' : 'Skills'} (${ids.length}/${revision.skills.length})`, publicar: 'Publicação' }} />
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
    <SkillPicker items={revision.skills} selected={ids} onChange={setIds} legend={plugins ? 'Plugins para publicar' : 'Skills para publicar'} selectAllRevision className={sections.hiddenUnless('skills')} />
    <aside className={`relative grid min-h-0 content-start gap-4 overflow-y-auto ${sections.hiddenUnless('publicar')} rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[13px]`}>
    <div className="grid gap-2">
      <p className="text-[14px] font-semibold text-[var(--title)]">{ids.length} de {revision.skills.length} {plugins ? 'plugins selecionados' : 'skills selecionadas'}</p>
      <p className="text-[12.5px] text-[var(--muted)]">{plugins ? 'O MCP usa import_plugin para preparar a instalação no cliente.' : revision.artifacts.some(a => a.requiresInstaller) ? 'Este pacote requer preparação com instalador no projeto.' : 'Pode ser usada sem instalador.'}</p>
      {repeatedNames && <p className="text-[12.5px] text-[var(--warning)]">Há skills com o mesmo nome em pastas diferentes. Confira o caminho (passe o mouse sobre a skill) antes de publicar.</p>}
    </div>
    {revision.artifacts.some(a => a.skillKeys.length > 1) && <p className="text-sm">Para baixar esta distribuição compartilhada pelo MCP, publique e libere na credencial todas as skills que constam nela.</p>}
    {unresolved.length > 0 && <div className="grid justify-items-start gap-2 text-sm">
      <p>Estes atalhos apontam para uma skill ausente ou com mais de uma origem possível. Remova os atalhos da seleção e marque diretamente as skills que deseja usar.</p>
      <ul className="list-disc break-all pl-5">{unresolved.map(skill => <li key={skill.id}>{skill.sourcePath ?? skill.name} → {skill.dependencies.filter(key => unavailable.has(key)).map(key => byKey.get(key)?.sourcePath ?? key).join(', ')}</li>)}</ul>
      <Button type="button" variant="outline" onClick={() => setIds(ids.filter(id => !unresolved.some(skill => skill.id === id)))}>Remover esses atalhos da seleção</Button>
    </div>}
    {missing.length > 0 && <div className="grid justify-items-start gap-2 text-sm">
      <p className="break-all">Esta seleção também requer {missing.map(s => s.sourcePath ?? s.name).join(', ')}.</p>
      <Button type="button" variant="outline" onClick={() => setIds([...ids, ...missing.map(s => s.id)])}>Incluir dependências</Button>
    </div>}
    {error && <ErrorState message={error} />}
    {conflict && <Button variant="outline" className="justify-self-start" onClick={() => void reload()}>Recarregar seleção publicada</Button>}
    <div className="grid gap-2">
      <Button loading={busy} disabled={!ids.length || conflict || unresolved.length > 0 || missing.length > 0} onClick={() => void publish()}>Publicar seleção</Button>
      <Link href="/credentials" className="text-center text-[12.5px] text-[var(--accent-strong)] underline underline-offset-4">Depois, liberar por credencial</Link>
    </div>
    <Evidence revision={revision} reload={reload} />
    <details>
      <summary className="cursor-pointer font-medium">Origem e downloads</summary>
      <p className="mt-3 break-all text-sm">Revisão completa · {revision.revision}</p>
      <dl className="mt-3 grid gap-2 break-words text-sm">{Object.entries(revision.provenance).map(([key, value]) => <div key={key}><dt className="font-medium">{key}</dt><dd className="break-all">{typeof value === 'string' ? value : JSON.stringify(value)}</dd></div>)}</dl>
      <ul className="mt-4 divide-y divide-[var(--border)] text-sm">{revision.artifacts.map((a,i) => <li key={i} className="py-2">
        <p>{a.client === 'any' ? 'Ambos os clientes' : clients[a.client as keyof typeof clients] ?? a.client} · {a.platform === 'any' ? 'Independente do sistema' : a.platform === 'win32-x64' ? 'Windows x64' : a.platform} · {(a.size / 1048576).toLocaleString('pt-BR', {maximumFractionDigits: 2})} MiB</p>
        <p>{plugins ? 'Plugin nativo' : a.requiresInstaller ? 'Executa instalador no projeto' : 'Pronto para uso após extração'} · {a.skillKeys.map(key => byKey.get(key)?.sourcePath ?? byKey.get(key)?.name ?? key).join(', ')}</p>
        <p className="whitespace-pre-wrap break-words text-[var(--muted)]">{a.instructions}</p>
        <a href={`/api/skills/revisions/${revision.id}/artifacts/${a.sha256}`} download className="mt-1 inline-block font-medium text-[var(--accent-strong)] underline underline-offset-4">Baixar ZIP completo</a>
      </li>)}</ul>
    </details>
    </aside>
    </div>
  </div>;
}

function PackageSource({pkg}: {pkg: PackageDetail}) {
  const router = useRouter();
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(event: React.FormEvent) {
    event.preventDefault();
    const pathname = window.location.pathname;
    setBusy(true);
    setError('');
    try {
      const job = await api.post<{id: string}>(`/skills/packages/${pkg.id}/update`, pkg.source ? {} : {source: source.trim()});
      if (window.location.pathname === pathname) router.push('/skills?import=' + encodeURIComponent(job.id));
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return <form className="mb-3 shrink-0" onSubmit={update}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      {pkg.source ? <p className="min-w-0 break-all text-sm text-[var(--muted)]">
        <span className="font-medium">Origem </span>
        {/^https:\/\//i.test(pkg.source) ? <a href={pkg.source} target="_blank" rel="noreferrer" className="underline underline-offset-4">{pkg.source}</a> : <code>{pkg.source}</code>}
      </p> : <Input aria-label="URL ou comando de origem deste pacote" placeholder="URL ou comando de origem deste pacote" value={source} onChange={event => setSource(event.target.value)} required maxLength={2048} className="min-w-[240px] flex-1" />}
      <Button variant="outline" type="submit" loading={busy} disabled={!pkg.source && !source.trim()}>{pkg.source ? 'Atualizar da origem' : 'Vincular origem e atualizar'}</Button>
    </div>
    {error && <ErrorState message={error} />}
  </form>;
}

export default function SkillPackagePage({params}: {params: Promise<{id: string}>}) {
  const {id} = use(params);
  const query = useSearchParams();
  const pkg = useApi<PackageDetail>('/skills/packages/' + id);
  const [selected, setSelected] = useState('');
  const revision = pkg.data?.revisions.find(r => r.id === (selected || query.get('revision') || pkg.data?.publishedRevisionId)) ?? pkg.data?.revisions[0];
  return <div className="flex min-h-0 flex-1 flex-col">
    <PageHeader title={pkg.data?.name ?? 'Pacote'} description={pkg.data?.source ? undefined : pkg.data?.sourceKey} breadcrumbs={[{label: 'Skills e plugins', href: '/skills'}, {label: pkg.data?.name ?? 'Pacote'}]}>
      {pkg.data && revision && <div className="w-full min-w-[260px] sm:w-80"><label className="sr-only" htmlFor="revision">Revisão</label>
        <SearchSelect value={revision.id} onValueChange={setSelected}>{pkg.data.revisions.map(r => <option key={r.id} value={r.id}>Revisão {revisionLabel(r.revision)}{r.id === pkg.data?.publishedRevisionId ? ' · publicada' : ''}</option>)}</SearchSelect></div>}
    </PageHeader>
    {pkg.data && <PackageSource key={pkg.data.id} pkg={pkg.data} />}
    {pkg.error && <ErrorState message={pkg.error} onRetry={() => void pkg.reload()} />}
    {pkg.loading && <SkeletonRows count={8} rowHeight={40} />}
    {pkg.data && revision && <RevisionView key={revision.id + ':' + pkg.data.publicationVersion} pkg={pkg.data} revision={revision} reload={pkg.reload} />}
  </div>;
}
