import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  adminUrlParamsSchema, instantiateRestApiDefinition, RestApiDefinitionError, saveRestApiDefinition,
  prisma, SLUG_RE, type RestApiDefinition, type User,
} from '@plugway/core';
import { z } from 'zod';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';
import { ImportOperationsPipe } from '../common/import-operations-pipe';
import { commitOperationSchema } from '../rest-endpoints/rest-import.controller';

const identity = {
  name: z.string().trim().min(1).max(80),
  slug: z.string().trim().toLowerCase().regex(SLUG_RE),
  baseUrl: z.string().trim().max(2000).optional().default(''),
};
const operation = commitOperationSchema.extend({ urlParams: adminUrlParamsSchema.default([]) });
const headerFields = z.array(z.object({
  name: z.string().trim().regex(/^[A-Za-z0-9-]{1,100}$/),
  prefix: z.string().max(64).optional(),
})).max(30);
const definitionSchema = z.object({
  ...identity,
  description: z.string().trim().max(2000).default(''),
  docsUrl: z.string().trim().max(2000).nullable().optional(),
  sourceFormat: z.string().trim().max(40).nullable().optional(),
  headerFields: headerFields.default([]),
  operations: z.array(operation).min(1),
}).strict();
const instanceSchema = z.object(identity).strict();
const operationsSchema = z.array(operation);
function summarize(definition: Pick<RestApiDefinition, 'id' | 'name' | 'slug' | 'description' | 'baseUrl' | 'docsUrl' | 'sourceFormat'>) {
  const { id, name, slug, description, baseUrl, docsUrl, sourceFormat } = definition;
  return { id, name, slug, description, baseUrl, docsUrl, sourceFormat };
}

@Controller('rest-api-definitions')
export class RestApiDefinitionsController {
  private async owned(user: User, id: string) {
    const definition = await prisma.restApiDefinition.findUnique({ where: { userId_id: { userId: user.id, id } } });
    if (!definition) throw new NotFoundException('Configuração de API não encontrada.');
    return definition;
  }

  @Get()
  async list(@CurrentUser() user: User) {
    const definitions = await prisma.restApiDefinition.findMany({
      where: { userId: user.id },
      select: { id: true, name: true, slug: true, description: true, baseUrl: true, docsUrl: true, sourceFormat: true, _count: { select: { instances: true } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return definitions.map(definition => ({ ...summarize(definition), instanceCount: definition._count.instances }));
  }

  @Get(':id')
  async get(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    const definition = await this.owned(user, id);
    const instances = await prisma.restService.findMany({
      where: { userId: user.id, definitionId: id },
      select: { id: true, name: true, slug: true, baseUrl: true, authStatus: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const operations = operationsSchema.parse(definition.operations).map(({ name, slug, method, path }) => ({ name, slug, method, path }));
    return { ...summarize(definition), operations, instances };
  }

  @Post()
  async save(@CurrentUser() user: User, @Body(new ImportOperationsPipe(definitionSchema)) input: z.infer<typeof definitionSchema>) {
    try {
      return await saveRestApiDefinition(user.id, input);
    } catch (err) {
      if (!(err instanceof RestApiDefinitionError)) throw err;
      if (err.conflict) throw new ConflictException(err.message);
      throw new BadRequestException(err.message);
    }
  }

  @Post(':id/instances')
  async instantiate(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(instanceSchema)) input: z.infer<typeof instanceSchema>,
  ) {
    await this.owned(user, id);
    try {
      return await instantiateRestApiDefinition(user.id, id, input);
    } catch (err) {
      if (!(err instanceof RestApiDefinitionError)) throw err;
      if (err.conflict) throw new ConflictException(err.message);
      throw new BadRequestException(err.message);
    }
  }
}
