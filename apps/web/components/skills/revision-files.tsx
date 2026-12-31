import { Download } from 'lucide-react';
import type { SkillRevision } from '@/lib/skill-packages';
import { CLIENT_LABEL } from './compatibility';
import { Section } from './section';

const megabytes = (bytes: number) => `${(bytes / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} MB`;
const clientName = (client: string) => (client === 'any' ? 'Qualquer cliente' : CLIENT_LABEL[client as keyof typeof CLIENT_LABEL] ?? client);
const platformName = (platform: string) => (platform === 'any' ? 'qualquer sistema' : platform === 'win32-x64' ? 'Windows x64' : platform);

/** Arquivos da revisão, um por cliente e sistema. */
export function RevisionFiles({ revision, plugins }: { revision: SkillRevision; plugins: boolean }) {
  if (!revision.artifacts.length) return null;
  const byKey = new Map(revision.skills.map((skill) => [skill.key, skill]));
  return (
    <Section title="Arquivos">
      <ul>
        {revision.artifacts.map((artifact) => (
          <li key={`${artifact.sha256}-${artifact.client}-${artifact.platform}`} className="border-t border-[var(--border)] py-2 [overflow-wrap:anywhere]">
            <p className="flex flex-wrap items-center justify-between gap-x-4">
              <span className="font-[475] text-[var(--title)]">{clientName(artifact.client)}, {platformName(artifact.platform)}</span>
              <a href={`/api/skills/revisions/${revision.id}/artifacts/${artifact.sha256}`} download className="inline-flex items-center gap-1 font-[475] text-[var(--accent-strong)] hover:underline max-lg:min-h-10">
                <Download className="size-3.5" aria-hidden="true" />Baixar ZIP completo, {megabytes(artifact.size)}
              </a>
            </p>
            <p>{plugins ? 'Plugin nativo' : artifact.requiresInstaller ? 'Executa instalador no projeto' : 'Pronto para uso depois de extrair'}: {artifact.skillKeys.map((key) => byKey.get(key)?.sourcePath ?? byKey.get(key)?.name ?? key).join(', ')}</p>
            <p className="whitespace-pre-wrap text-[var(--muted)]">{artifact.instructions}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
