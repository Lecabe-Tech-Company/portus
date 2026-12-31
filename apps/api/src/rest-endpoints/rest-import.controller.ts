import { Body, Controller, Get, GoneException, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  MAX_SPEC_BYTES,
  NEW_ENDPOINT_RESPONSE_POLICY,
  REST_RESPONSE_POLICIES,
  httpMethodSchema,
  restHeaderInputSchema,
  urlParamsSchema,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';
import { ImportOperationsPipe } from '../common/import-operations-pipe';
import { RestImportService } from './rest-import.service';
import { listOfficialRestPresets } from './official-rest-presets';

const previewSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('url'),
    url: z.string().trim().min(1, 'Informe a URL da API ou documentação').max(2000),
    headers: z.record(z.string().max(4096)).optional(),
  }),
  z.object({
    mode: z.literal('document'),
    content: z.string().min(1, 'Cole ou envie o documento OpenAPI, Swagger ou Postman').max(MAX_SPEC_BYTES),
  }),
  z.object({ mode: z.literal('official'), slug: z.string().trim().min(2).max(40) }),
]);

const jsonObject = z.record(z.unknown()).nullable();

export const commitOperationSchema = z.object({
  slug: z.string().trim().toLowerCase(),
  name: z.string().trim().min(1, 'Informe o nome do endpoint').max(80),
  description: z.string().trim().max(2000).default(''),
  method: httpMethodSchema,
  path: z.string().trim().max(1500).default('/'),
  urlParams: urlParamsSchema.default([]),
  inputSchema: jsonObject.optional().default(null),
  outputSchema: jsonObject.optional().default(null),
  timeoutMs: z.number().int().min(1000).max(60000).default(30000),
});

const commitSchema = z.object({
  service: z.object({
    mode: z.enum(['none', 'existing', 'create']).default('create'),
    existingId: z.string().uuid().optional(),
    create: z
      .object({
        name: z.string().trim().min(1, 'Informe o nome do serviço').max(80),
        slug: z.string().trim().toLowerCase(),
        description: z.string().trim().max(2000).optional().default(''),
        baseUrl: z.string().trim().max(2000).nullable().optional(),
        docsUrl: z.string().trim().max(2000).nullable().optional(),
        sourceFormat: z.string().trim().max(40).nullable().optional(),
      })
      .optional(),
  }),
  baseUrl: z.string().trim().min(1, 'Informe a URL base da API').max(2000),
  /** Por segurança (RN-EVO-073), endpoints importados nascem como rascunho (enabled: false) por padrão. */
  enabled: z.boolean().default(false),
  responsePolicy: z.enum(REST_RESPONSE_POLICIES).default(NEW_ENDPOINT_RESPONSE_POLICY),
  sharedHeaders: z.array(restHeaderInputSchema).max(15).default([]),
  operations: z.array(commitOperationSchema).min(1, 'Selecione ao menos um endpoint'),
});

@Controller('rest-endpoints/import')
export class RestImportController {
  constructor(private readonly svc: RestImportService) {}

  @Get('official')
  official() {
    return listOfficialRestPresets();
  }

  @Post('preview')
  @HttpCode(200)
  preview(@CurrentUser() user: User, @Body(new ZodPipe(previewSchema)) body: z.infer<typeof previewSchema>) {
    return this.svc.preview(user, body);
  }

  @Post('commit')
  @HttpCode(201)
  async commit(@CurrentUser() user: User, @Body(new ImportOperationsPipe(commitSchema)) body: z.infer<typeof commitSchema>) {
    if (body.service.mode !== 'create' || !body.service.create || body.enabled || body.sharedHeaders.some(header => header.value || header.template)) {
      throw new GoneException('Importe a configuração da API e crie uma instância separada para definir autenticação e habilitar endpoints.');
    }
    const definition = await this.svc.commit(user, {
      ...body.service.create,
      baseUrl: body.baseUrl,
      operations: body.operations,
      headerFields: body.sharedHeaders.map(({ name }) => ({ name })),
    });
    return { definition };
  }

  @Post('jobs')
  legacyJob() {
    throw new GoneException('O importador mudou. Recarregue o Plugway para importar uma configuração de API.');
  }
}
