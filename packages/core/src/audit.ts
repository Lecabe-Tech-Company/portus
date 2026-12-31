import { prisma, type AuditOutcome, type Prisma } from './db';

export interface AuditEntry {
  companyId: string;
  /** Nulo quando a ação não tem pessoa (por exemplo, sistema). */
  actorId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  outcome: AuditOutcome;
}

const SHAPE = /^[a-z][a-z0-9_.]{0,63}$/;

/**
 * Grava a auditoria só com a lista fixa de campos de `AuditEntry`. Qualquer outra propriedade do objeto
 * recebido é descartada, para que um segredo passado por engano nunca chegue ao banco (RN-COMP-06).
 */
export async function recordAudit(entry: AuditEntry, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<void> {
  if (!SHAPE.test(entry.action) || !SHAPE.test(entry.targetType) || entry.targetType.length > 32) {
    throw new Error('Registro de auditoria inválido');
  }
  await db.auditLog.create({
    data: {
      companyId: entry.companyId,
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId == null ? null : String(entry.targetId).slice(0, 64),
      outcome: entry.outcome,
    },
  });
}
