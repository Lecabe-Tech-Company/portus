import { Body, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { COMPANY_NAME_MAX, type CompanyView } from '@plugway/shared';
import { CompanyExistsError, createCompany, manageCapabilities, renameCompany, resolveCompanyActor, type CompanyRecord, type User } from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';

const body = z
  .object({
    name: z.string().trim().min(1, 'Informe o nome da company').max(COMPANY_NAME_MAX, `Use até ${COMPANY_NAME_MAX} caracteres`),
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

  /** Toda conta já tem a sua company; uma segunda é recusada pelo índice único do banco. */
  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async create(@CurrentUser() user: User, @Body(new ZodPipe(body)) input: Body): Promise<CompanyView> {
    try {
      const company = await createCompany(user.id, input.name);
      return view(company, 'owner');
    } catch (error) {
      if (error instanceof CompanyExistsError) throw new HttpException({ message: error.message, code: 'COMPANY_EXISTS' }, 409);
      throw error;
    }
  }
}
