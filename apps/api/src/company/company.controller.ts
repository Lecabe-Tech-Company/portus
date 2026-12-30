import { Body, Controller, ForbiddenException, Get, Header, HttpException, InternalServerErrorException, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { checkCompanyName, type CompanyView } from '@plugway/shared';
import { manageCapabilities, recordAudit, renameCompany, resolveCompanyActor, type CompanyRecord, type User } from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';

/** A regra do nome é a de `checkCompanyName`, a mesma do core e da tela. */
const body = z
  .object({
    name: z
      .string({ required_error: 'Informe o nome da company', invalid_type_error: 'Informe o nome da company' })
      .transform((value, ctx) => {
        const checked = checkCompanyName(value);
        if (checked.ok) return checked.name;
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: checked.message });
        return z.NEVER;
      }),
  })
  .strict();
type Body = z.infer<typeof body>;

/** Mesma recusa para qualquer falta de acesso (RN-COMP-05): a resposta não diz o que existe. */
const refused = () => new ForbiddenException('Sem acesso');

function view(company: CompanyRecord, role: CompanyView['role']): CompanyView {
  return { id: company.id, name: company.name, role, can: manageCapabilities(role), createdAt: company.createdAt.toISOString() };
}

@Controller('company')
export class CompanyController {
  /** A company é sempre a do contexto da sessão: nenhum identificador de company vem do cliente. */
  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentUser() user: User): Promise<CompanyView> {
    const found = await resolveCompanyActor(user.id);
    if (!found) throw refused();
    return view(found.company, found.actor.role);
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  async rename(@CurrentUser() user: User, @Body(new ZodPipe(body)) input: Body): Promise<CompanyView> {
    const found = await resolveCompanyActor(user.id);
    if (!found) throw refused();
    const result = await renameCompany(found.actor, input.name);
    if (result.status === 'denied') throw refused();
    if (result.status === 'invalid') throw new HttpException({ message: 'Nome inválido', fields: { name: 'Nome inválido' } }, 400);
    return view(result.company, found.actor.role);
  }

  /**
   * Toda conta nasce com a sua company (gatilho no banco) e só tem uma: criar outra é sempre recusado,
   * sem tentar gravar nada, e a recusa fica na auditoria da company que a conta já tem.
   */
  @Post()
  @Header('Cache-Control', 'no-store')
  async create(@CurrentUser() user: User, @Body(new ZodPipe(body)) _input: Body): Promise<never> {
    const found = await resolveCompanyActor(user.id);
    if (!found) throw new InternalServerErrorException('Conta sem company');
    await recordAudit({ companyId: found.company.id, actorId: user.id, action: 'company.create', targetType: 'company', targetId: found.company.id, outcome: 'denied' });
    throw new HttpException({ message: 'Esta conta já tem uma company', code: 'COMPANY_EXISTS' }, 409);
  }
}
