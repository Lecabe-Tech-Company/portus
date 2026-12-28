import { checkCompanyName, type CompanyRole } from '@plugway/shared';
import { recordAudit } from './audit';
import { prisma } from './db';
import { canManage } from './management';

export interface CompanyActor {
  userId: string;
  companyId: string;
  role: CompanyRole;
}

export interface CompanyRecord {
  id: string;
  name: string;
  ownerId: string;
  createdAt: Date;
}

const select = { id: true, name: true, ownerId: true, createdAt: true } as const;

/**
 * Quem a pessoa é na company do contexto. Nesta entrega só o dono existe: a company é a da conta.
 * Admin e membro entram com a entrega de pessoas, pelo mesmo retorno.
 */
export async function resolveCompanyActor(userId: string): Promise<{ actor: CompanyActor; company: CompanyRecord } | null> {
  const company = await prisma.company.findUnique({ where: { ownerId: userId }, select });
  return company ? { actor: { userId, companyId: company.id, role: 'owner' }, company } : null;
}

export type RenameResult =
  | { status: 'renamed'; company: CompanyRecord }
  | { status: 'denied' }
  | { status: 'invalid' };

/** Renomeia a company se `canManage` permitir; grava a auditoria da decisão (RN-COMP-06). */
export async function renameCompany(actor: CompanyActor, rawName: unknown): Promise<RenameResult> {
  const audit = { companyId: actor.companyId, actorId: actor.userId, action: 'company.rename', targetType: 'company', targetId: actor.companyId };
  if (!canManage({ role: actor.role, action: 'rename_company' })) {
    await recordAudit({ ...audit, outcome: 'denied' });
    return { status: 'denied' };
  }
  const checked = checkCompanyName(rawName);
  if (!checked.ok) return { status: 'invalid' };
  const name = checked.name;
  const company = await prisma.$transaction(async (tx) => {
    const updated = await tx.company.update({ where: { id: actor.companyId }, data: { name }, select });
    await recordAudit({ ...audit, outcome: 'allowed' }, tx);
    return updated;
  });
  return { status: 'renamed', company };
}
