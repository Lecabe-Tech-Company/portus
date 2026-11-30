import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { connectorLogoSchema, env, upstreamClientMetadataDocument, type User } from '@plugway/core';
import { CurrentUser, Public, readSession, type AuthedRequest } from '../common/session';
import { ZodPipe } from '../common/zod';
import { InstallationsService, type CreateInstallation } from './installations.service';

const slug = z.string().trim().toLowerCase();
const name = z.string().trim().min(1, 'Informe um nome').max(80);
const logoUrl = connectorLogoSchema.nullable().optional();
const header = z.object({
  name: z.string().trim().regex(/^[A-Za-z0-9-]{1,100}$/, 'Nome de header inválido'),
  value: z.string().max(8192),
});

const oauthClient = z.object({
  clientId: z.string().trim().max(500),
  clientSecret: z.string().max(2000).optional(),
});
const oauthScopes = z.string().trim().max(1000).regex(/^[\w:./ -]*$/, 'Escopos inválidos').optional();

const probeSchema = z
  .object({ templateId: z.string().uuid().optional(), url: z.string().trim().url('URL inválida').max(2000).optional() })
  .refine((v) => Boolean(v.templateId || v.url), 'Informe templateId ou url');

const createSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('template'),
    templateId: z.string().uuid(),
    slug,
    name,
    logoUrl,
    values: z.record(z.string().max(8192)).default({}),
    oauthClient: oauthClient.optional(),
    oauthScopes,
    endpointIds: z.array(z.string().uuid()).max(500).optional(),
  }),
  z.object({
    source: z.literal('remote'),
    url: z.string().trim().url('URL inválida').max(2000),
    transport: z.enum(['http', 'sse']),
    slug,
    name,
    logoUrl,
    upstreamAuth: z.enum(['none', 'headers', 'oauth']).default('none'),
    headers: z.array(header).max(20).default([]),
    oauthClient: oauthClient.optional(),
    oauthScopes,
  }),
]);

const updateSchema = z.object({
  name: name.optional(),
  slug: slug.optional(),
  logoUrl,
  url: z.string().trim().url('URL inválida').max(2000).optional(),
  transport: z.enum(['http', 'sse']).optional(),
  upstreamAuth: z.enum(['none', 'headers', 'oauth']).optional(),
  values: z.record(z.string().max(8192)).optional(),
  headers: z.array(header.extend({ value: z.string().max(8192).optional() })).max(20).optional(),
  oauthClient: oauthClient.nullable().optional(),
  oauthScopes,
  endpointIds: z.array(z.string().uuid()).max(500).optional(),
  enabled: z.boolean().optional(),
});

@Controller('installations')
export class InstallationsController {
  constructor(private readonly svc: InstallationsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.svc.list(user);
  }

  @Post()
  create(@CurrentUser() user: User, @Body(new ZodPipe(createSchema)) body: CreateInstallation) {
    return this.svc.create(user, body);
  }

  /** Antes de instalar: o provedor OAuth aceita registro automático ou exige Client ID / Secret? */
  @Post('oauth/probe')
  @HttpCode(200)
  probeOAuth(@CurrentUser() user: User, @Body(new ZodPipe(probeSchema)) body: z.infer<typeof probeSchema>) {
    return this.svc.probeOAuth(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(user, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>) {
    return this.svc.update(user, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(user, id);
  }

  @Post(':id/refresh')
  @HttpCode(200)
  refresh(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.refresh(user, id);
  }

  @Post(':id/upgrade')
  @HttpCode(200)
  upgrade(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.upgrade(user, id);
  }

  @Get(':id/oauth/registration')
  oauthRegistration(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Query('fresh') fresh?: string) {
    return this.svc.oauthRegistration(user, id, fresh === '1');
  }

  @Post(':id/oauth/start')
  @HttpCode(200)
  startOAuth(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.startOAuth(user, id);
  }

  @Post(':id/oauth/disconnect')
  @HttpCode(200)
  disconnectOAuth(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.disconnectOAuth(user, id);
  }
}

/** Callback e Client ID Metadata Document (CIMD) do OAuth upstream (SPEC §9.2). */
@Controller('oauth/upstream')
export class UpstreamOAuthController {
  constructor(private readonly svc: InstallationsService) {}

  @Public()
  @Get('client-metadata.json')
  clientMetadata(@Res() res: Response) {
    return res
      .setHeader('Content-Type', 'application/json; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .setHeader('Access-Control-Allow-Origin', '*')
      .json(upstreamClientMetadataDocument());
  }

  @Public()
  @Get('callback')
  async callback(
    @Req() req: AuthedRequest,
    @Query('state') state: string,
    @Query('code') code: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    if (error || !state || !code) {
      return res.redirect(`${env.appUrl}/installations?oauth=error&reason=${encodeURIComponent(error || 'missing_code')}`);
    }
    try {
      const session = await readSession(req);
      if (!session?.mfaPassed) return res.redirect(`${env.appUrl}/login?next=${encodeURIComponent(req.originalUrl)}`);
      const id = await this.svc.finishOAuth(session.user.id, state, code);
      return res.redirect(`${env.appUrl}/installations/${id}?oauth=ok`);
    } catch (err) {
      return res.redirect(`${env.appUrl}/installations?oauth=error&reason=${encodeURIComponent((err as Error).message.slice(0, 200))}`);
    }
  }
}
