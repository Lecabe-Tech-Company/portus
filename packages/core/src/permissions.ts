import { USE_RESOURCE_KINDS, type UseResourceKind } from '@plugway/shared';

export interface UseCompany {
  id: string;
  ownerId: string;
}

export interface UseRequest {
  /** Quem pede. */
  userId: string;
  /** Company do contexto da requisição (sessão ou chave), nunca um identificador vindo do cliente. */
  company: UseCompany;
  /** Recurso pedido e a company a que ele pertence. */
  resource: { kind: UseResourceKind; companyId: string };
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * Ponto único da pergunta "esta pessoa pode usar este recurso?" (RN-COMP-04).
 * Nega por padrão: só o dono da company do recurso usa. Entrada ausente, inválida ou uma
 * exceção ao lê-la também negam. O ramo de membro entra com a entrega de teams.
 */
export function canUse(request: unknown): boolean {
  try {
    const { userId, company, resource } = request as UseRequest;
    if (!nonEmpty(userId) || !nonEmpty(company?.id) || !nonEmpty(company?.ownerId)) return false;
    if (!USE_RESOURCE_KINDS.includes(resource?.kind) || !nonEmpty(resource?.companyId)) return false;
    if (resource.companyId !== company.id) return false;
    if (company.ownerId === userId) return true;
  } catch {
    return false;
  }
  return false;
}
