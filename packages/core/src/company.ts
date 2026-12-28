import { COMPANY_NAME_MAX, type CompanyRole } from '@plugway/shared';
import { recordAudit } from './audit';
import { prisma, Prisma } from './db';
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

/** Nome válido: sem espaços nas pontas, de 1 a 80 caracteres, sem caracteres de controle. */
export function normalizeCompanyName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (name.length < 1 || name.length > COMPANY_NAME_MAX || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

/**
 * Quem a pessoa é na company do contexto. Nesta entrega só o dono existe: a company é a da conta.
 * Admin e membro entram com a entrega de pessoas, pelo mesmo retorno.
 */
export async function resolveCompanyActor(userId: string): Promise<{ actor: CompanyActor; company: CompanyRecord } | null> {
  const company = await prisma.company.findUnique({ where: { ownerId: userId }, select });
  return company ? { actor: { userId, companyId: company.id, role: 'owner' }, company } : null;
}

export class CompanyExistsError extends Error {
  constructor() {
    super('Esta conta já tem uma company');
  }
}

/**
 * Cria a company da conta. Toda conta já nasce com uma (gatilho no banco), então só falha:
 * o índice único em `ownerId` é quem recusa a segunda (RN-COMP-01).
 */
export async function createCompany(userId: string, name: string): Promise<CompanyRecord> {
  const valid = normalizeCompanyName(name);
  if (!valid) throw new Error('Nome da company inválido');
  try {
    return await prisma.company.create({ data: { ownerId: userId, name: valid }, select });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new CompanyExistsError();
    throw error;
  }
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
  const name = normalizeCompanyName(rawName);
  if (!name) return { status: 'invalid' };
  const company = await prisma.$transaction(async (tx) => {
    const updated = await tx.company.update({ where: { id: actor.companyId }, data: { name }, select });
    await recordAudit({ ...audit, outcome: 'allowed' }, tx);
    return updated;
  });
  return { status: 'renamed', company };
}
