import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  MAX_SPEC_BYTES,
  REST_RESPONSE_POLICIES,
  httpMethodSchema,
  restHeaderInputSchema,
  urlParamsSchema,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';
import { RestImportService, type ImportJobProgress } from './rest-import.service';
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
  commit(@CurrentUser() user: User, @Body(new ZodPipe(commitSchema)) body: z.infer<typeof commitSchema>) {
    return this.svc.commit(user, body);
  }

  @Post('jobs')
  @HttpCode(202)
  startJob(@CurrentUser() user: User, @Body(new ZodPipe(commitSchema)) body: z.infer<typeof commitSchema>) {
    return this.svc.startImportJob(user, body);
  }

  @Get('jobs/:jobId')
  getJob(@CurrentUser() user: User, @Param('jobId') jobId: string) {
    return this.svc.getImportJob(user.id, jobId);
  }

  @Get('jobs/:jobId/stream')
  streamJob(@CurrentUser() user: User, @Param('jobId') jobId: string, @Req() req: Request, @Res() res: Response) {
    let closed = false;
    let heartbeat: NodeJS.Timeout | null = null;
    let unsubscribe: () => void = () => undefined;

    const writeEvent = (progress: ImportJobProgress) => {
      if (closed || res.writableEnded) return;
      const eventName =
        progress.status === 'completed' ? 'completed' : progress.status === 'failed' ? 'failed' : 'progress';
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(progress)}\n\n`);
      if (progress.status === 'completed' || progress.status === 'failed') {
        cleanup();
        res.end();
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      unsubscribe();
    };

    // Verifica propriedade e existência do job ANTES de abrir headers SSE (permite retornar 404 JSON padrão)
    const sub = this.svc.subscribeImportJob(user.id, jobId, writeEvent);
    unsubscribe = sub.unsubscribe;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    req.on('close', cleanup);

    // Envia imediatamente o estado atual (garante ausência de race condition mesmo em jobs rápidos)
    writeEvent(sub.initial);

    if (!closed) {
      heartbeat = setInterval(() => {
        if (closed || res.writableEnded) {
          cleanup();
          return;
        }
        res.write(': ping\n\n');
      }, 15_000);
    }
  }
}
