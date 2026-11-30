import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  MAX_COMMIT_OPERATIONS,
  MAX_SPEC_BYTES,
  REST_RESPONSE_POLICIES,
  httpMethodSchema,
  restHeaderInputSchema,
  urlParamsSchema,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';
import { RestImportService } from './rest-import.service';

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
]);

const jsonObject = z.record(z.unknown()).nullable();

const commitOperationSchema = z.object({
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
  responsePolicy: z.enum(REST_RESPONSE_POLICIES).default('metadata_only'),
  sharedHeaders: z.array(restHeaderInputSchema).max(15).default([]),
  operations: z.array(commitOperationSchema).min(1, 'Selecione ao menos um endpoint').max(MAX_COMMIT_OPERATIONS),
});

@Controller('rest-endpoints/import')
export class RestImportController {
  constructor(private readonly svc: RestImportService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@CurrentUser() user: User, @Body(new ZodPipe(previewSchema)) body: z.infer<typeof previewSchema>) {
    return this.svc.preview(user, body);
  }

  @Post('commit')
  @HttpCode(201)
  commit(@CurrentUser() user: User, @Body(new ZodPipe(commitSchema)) body: z.infer<typeof commitSchema>) {
    return this.svc.commit(user, body);
  }
}
