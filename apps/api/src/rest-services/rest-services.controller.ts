import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { env, httpMethodSchema, type User } from '@plugway/core';
import { CurrentUser, Public } from '../common/session';
import { ZodPipe } from '../common/zod';
import { RestServicesService } from './rest-services.service';

const slug = z.string().trim().toLowerCase();
const name = z.string().trim().min(1, 'Informe um nome').max(80);
const optionalUrl = z.string().trim().max(2000).nullable().optional();

const createSchema = z.object({
  slug,
  name,
  description: z.string().trim().max(2000).default(''),
  baseUrl: optionalUrl,
  docsUrl: optionalUrl,
  sourceFormat: z.string().trim().max(40).nullable().optional(),
});

const updateSchema = z.object({
  slug: slug.optional(),
  name: name.optional(),
  description: z.string().trim().max(2000).optional(),
  baseUrl: optionalUrl,
  docsUrl: optionalUrl,
});

const injectionFields = {
  headerName: z.string().trim().max(100).optional(),
  tokenPrefix: z.string().max(64).optional(),
  refreshMarginSec: z.number().int().min(0).max(3600).optional(),
  retryOn401: z.boolean().optional(),
  retryOn403: z.boolean().optional(),
};

const customHeaderSchema = z.object({
  name: z.string().trim().max(100),
  value: z.string().max(8192).optional(),
  secret: z.boolean().optional(),
});

const updateAuthSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({
    type: z.literal('bearer_token'),
    token: z.string().max(8192).optional(),
    headerName: z.string().trim().max(100).optional(),
    tokenPrefix: z.string().max(64).optional(),
  }),
  z.object({
    type: z.literal('oauth2_client_credentials'),
    tokenUrl: z.string().trim().min(1, 'Informe a URL de token').max(2000),
    clientId: z.string().trim().min(1, 'Informe o Client ID').max(500),
    clientSecret: z.string().max(4096).optional(),
    clearClientSecret: z.boolean().optional(),
    scope: z.string().max(1000).optional(),
    audience: z.string().max(500).optional(),
    clientAuthMethod: z.enum(['body', 'basic']).optional(),
    extraParams: z.record(z.string().max(500)).optional(),
    tokenPath: z.string().max(200).optional(),
    expiresInPath: z.string().max(200).optional(),
    fallbackTtlSec: z.number().int().min(0).max(365 * 86400).optional(),
    ...injectionFields,
  }),
  z.object({
    type: z.literal('oauth2_authorization_code'),
    authorizationUrl: z.string().trim().min(1, 'Informe a URL de autorização').max(2000),
    tokenUrl: z.string().trim().min(1, 'Informe a URL de token').max(2000),
    clientId: z.string().trim().min(1, 'Informe o Client ID').max(500),
    clientSecret: z.string().max(4096).optional(),
    clearClientSecret: z.boolean().optional(),
    scopes: z.string().max(1000).optional(),
    usePkce: z.boolean().optional(),
    clientAuthMethod: z.enum(['body', 'basic']).optional(),
    extraAuthParams: z.record(z.string().max(500)).optional(),
    tokenPath: z.string().max(200).optional(),
    refreshTokenPath: z.string().max(200).optional(),
    expiresInPath: z.string().max(200).optional(),
    fallbackTtlSec: z.number().int().min(0).max(365 * 86400).optional(),
    ...injectionFields,
  }),
  z.object({
    type: z.literal('custom_token'),
    source: z.enum(['endpoint', 'direct']),
    authEndpointId: z.string().uuid().nullable().optional(),
    requestBody: z.string().max(65536).optional(),
    keepRequestBody: z.boolean().optional(),
    tokenUrl: z.string().trim().max(2000).optional(),
    method: httpMethodSchema.optional(),
    headers: z.array(customHeaderSchema).max(20).optional(),
    bodyFormat: z.enum(['json', 'form', 'none']).optional(),
    body: z.string().max(65536).optional(),
    keepBody: z.boolean().optional(),
    tokenPath: z.string().trim().min(1, 'Informe o caminho JSON do token').max(200),
    expiresInPath: z.string().max(200).optional(),
    expiresAtPath: z.string().max(200).optional(),
    fallbackTtlSec: z.number().int().min(0).max(365 * 86400).optional(),
    ...injectionFields,
  }),
]);

/** Callback OAuth 2.0 Authorization Code para serviços REST. Rota pública protegida pelo `state` HMAC assinado + nonce. */
@Controller('rest-services/oauth')
export class RestServiceOAuthCallbackController {
  constructor(private readonly svc: RestServicesService) {}

  @Public()
  @Get('callback')
  async callback(
    @Query('state') state: string,
    @Query('code') code: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    if (error || !state || !code) {
      return res.redirect(`${env.appUrl}/endpoints?serviceAuth=error&reason=${encodeURIComponent(error || 'missing_code')}`);
    }
    try {
      const { serviceId } = await this.svc.handleOAuthCallback(state, code);
      return res.redirect(`${env.appUrl}/endpoints/services/${encodeURIComponent(serviceId)}/auth?serviceAuth=ok`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'oauth_failed';
      return res.redirect(`${env.appUrl}/endpoints?serviceAuth=error&reason=${encodeURIComponent(reason.slice(0, 160))}`);
    }
  }
}

@Controller('rest-services')
export class RestServicesController {
  constructor(private readonly svc: RestServicesService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.svc.list(user);
  }

  @Post()
  create(@CurrentUser() user: User, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>) {
    return this.svc.create(user, body);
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

  @Patch(':id/auth')
  updateAuth(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateAuthSchema)) body: z.infer<typeof updateAuthSchema>,
  ) {
    return this.svc.updateAuth(user, id, body);
  }

  @Patch(':id/headers')
  updateInstanceHeaders(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(z.array(z.object({
      name: z.string().trim().regex(/^[A-Za-z0-9-]{1,100}$/),
      value: z.string().max(8192).regex(/^[^\r\n\u0000]*$/).optional(),
    }).strict()).max(30))) headers: { name: string; value?: string }[],
  ) {
    return this.svc.updateInstanceHeaders(user, id, headers);
  }

  @Post(':id/auth/refresh')
  @HttpCode(200)
  refreshAuth(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.refreshAuth(user, id);
  }

  @Post(':id/auth/oauth/start')
  @HttpCode(200)
  startOAuth(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.startOAuth(user, id);
  }

  @Post(':id/auth/disconnect')
  @HttpCode(200)
  disconnectAuth(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.disconnectAuth(user, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('deleteEndpoints') deleteEndpoints?: string,
  ) {
    return this.svc.remove(user, id, deleteEndpoints === 'true' || deleteEndpoints === '1');
  }
}
