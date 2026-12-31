import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  NEW_ENDPOINT_RESPONSE_POLICY,
  REST_RESPONSE_POLICIES,
  httpMethodSchema,
  restHeaderInputSchema,
  adminUrlParamsSchema,
  endpointHooksSchema,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';
import { RestEndpointsService } from './rest-endpoints.service';

const slug = z.string().trim().toLowerCase();
const activateDraftsSchema = z.object({ serviceId: z.string().uuid().nullable() });
const bulkEnabledSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Selecione ao menos um endpoint').max(500),
  enabled: z.boolean(),
});
const name = z.string().trim().min(1, 'Informe um nome').max(80);
const jsonObject = z.record(z.unknown()).nullable();

const createSchema = z.object({
  slug,
  name,
  description: z.string().trim().max(2000).default(''),
  serviceId: z.string().uuid().nullable().optional().default(null),
  useServiceAuth: z.boolean().default(true),
  method: httpMethodSchema.default('GET'),
  url: z.string().trim().min(1, 'Informe a URL do endpoint').max(2000),
  headers: z.array(restHeaderInputSchema).max(30).default([]),
  urlParams: adminUrlParamsSchema.default([]),
  inputSchema: jsonObject.optional().default(null),
  outputSchema: jsonObject.optional().default(null),
  timeoutMs: z.number().int().min(1000).max(60000).default(30000),
  enabled: z.boolean().default(true),
  responsePolicy: z.enum(REST_RESPONSE_POLICIES).default(NEW_ENDPOINT_RESPONSE_POLICY),
  hooks: endpointHooksSchema.optional().default({ pre: [], post: [] }),
});

const updateSchema = z.object({
  slug: slug.optional(),
  name: name.optional(),
  description: z.string().trim().max(2000).optional(),
  serviceId: z.string().uuid().nullable().optional(),
  useServiceAuth: z.boolean().optional(),
  method: httpMethodSchema.optional(),
  url: z.string().trim().min(1).max(2000).optional(),
  headers: z.array(restHeaderInputSchema).max(30).optional(),
  urlParams: adminUrlParamsSchema.optional(),
  inputSchema: jsonObject.optional(),
  outputSchema: jsonObject.optional(),
  timeoutMs: z.number().int().min(1000).max(60000).optional(),
  enabled: z.boolean().optional(),
  responsePolicy: z.enum(REST_RESPONSE_POLICIES).optional(),
  hooks: endpointHooksSchema.optional(),
});

const testSchema = z.object({
  params: z.record(z.unknown()).optional(),
  pathParams: z.record(z.unknown()).optional(),
  query: z.record(z.unknown()).optional(),
  body: z.unknown().optional(),
  headers: z.record(z.string().max(8192)).optional(),
});

@Controller('rest-endpoints')
export class RestEndpointsController {
  constructor(private readonly svc: RestEndpointsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.svc.list(user);
  }

  @Post()
  create(@CurrentUser() user: User, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>) {
    return this.svc.create(user, body);
  }

  @Post('activate-drafts')
  @HttpCode(200)
  activateDrafts(
    @CurrentUser() user: User,
    @Body(new ZodPipe(activateDraftsSchema)) body: z.infer<typeof activateDraftsSchema>,
  ) {
    return this.svc.activateDrafts(user, body.serviceId);
  }

  @Post('bulk-enabled')
  @HttpCode(200)
  bulkSetEnabled(
    @CurrentUser() user: User,
    @Body(new ZodPipe(bulkEnabledSchema)) body: z.infer<typeof bulkEnabledSchema>,
  ) {
    return this.svc.bulkSetEnabled(user, body.ids, body.enabled);
  }

  @Get(':id')
  get(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(user, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>,
  ) {
    return this.svc.update(user, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(user, id);
  }

  @Post(':id/test')
  @HttpCode(200)
  test(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(testSchema)) body: z.infer<typeof testSchema>,
  ) {
    return this.svc.test(user, id, body);
  }
}
