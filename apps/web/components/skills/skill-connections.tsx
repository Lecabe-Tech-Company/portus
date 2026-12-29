import Link from 'next/link';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { Grant } from '@/lib/types';
import { Section } from './section';
import { connectionsBySkill } from './use-shelf';

/** Quem já pode usar: a publicação sozinha não libera nada, a conexão libera. */
export function SkillConnections({ skillIds }: { skillIds: string[] }) {
  const grants = useApi<Grant[]>('/grants');
  const bySkill = connectionsBySkill(grants.data);
  const connections = new Map(skillIds.flatMap((id) => bySkill.get(id) ?? []).map((grant) => [grant.id, grant.name]));
  return (
    <Section title="Conexões que usam">
      {grants.loading && <Skeleton className="h-9" />}
      {grants.error && <p className="text-[var(--muted)]">Não foi possível ver as conexões agora.</p>}
      {grants.data && !connections.size && <p className="text-[var(--muted)]">Nenhuma ainda. Depois de publicar, libere a Skill em uma conexão.</p>}
      {connections.size > 0 && (
        <ul>
          {[...connections].map(([id, name]) => (
            <li key={id} className="border-t border-[var(--border)]">
              <Link href={`/credentials/${id}`} className="block truncate py-2 text-[var(--title)] hover:underline">{name}</Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
