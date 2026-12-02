import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  OAUTH_CODE_TTL_SEC,
  buildRedirect,
  configuredEndpointIds,
  oauthCodeKey,
  oauthRequestKey,
  prisma,
  publishedSkills,
  randomToken,
  type IssuedCode,
  type PendingAuthorization,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { RedisService } from '../common/redis.service';
import { ZodPipe } from '../common/zod';
import { grantScopeItemSchema, normalizeGrantScopes, normalizeSkillIds, skillIdsSchema } from '../grants/grants.controller';

const approveSchema = z.object({
  skillIds: skillIdsSchema,
  installationIds: z.array(z.string().uuid()).max(500).optional(),
  installations: z.array(grantScopeItemSchema).max(500).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  allowAdminTools: z.boolean().optional().default(false),
});

function summarizeTools(raw: unknown) {
  const list = (raw as { name: string; description?: string; annotations?: { readOnlyHint?: boolean } }[] | undefined) ?? [];
  return list.map((t) => ({
    name: t.name,
    description: t.description ? t.description.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim().slice(0, 140) : '',
    readOnly: t.annotations?.readOnlyHint === true,
  }));
}

/** Tela de consentimento do OAuth do Plugway (SPEC §8.2). O AS em apps/mcp cria o pedido e troca o code. */
@Controller('oauth/requests')
export class ConsentController {
  constructor(private readonly redis: RedisService) {}

  private async pending(id: string) {
    const raw = await this.redis.client.get(oauthRequestKey(id));
    if (!raw) throw new NotFoundException('Pedido de autorização expirado. Volte ao seu cliente e conecte de novo.');
    return JSON.parse(raw) as PendingAuthorization;
  }

  @Get(':id')
  async get(@CurrentUser() user: User, @Param('id') id: string) {
    const req = await this.pending(id);
    const installations = await prisma.installation.findMany({
      where: { userId: user.id },
      select: { id: true, slug: true, name: true, status: true, transport: true, config: true, toolCache: { select: { tools: true } } },
      orderBy: { name: 'asc' },
    });
    const hasBuiltin = installations.some((i) => i.transport === 'builtin');
    const userEndpoints = hasBuiltin
      ? await prisma.restEndpoint.findMany({
          where: { userId: user.id },
          select: {
            id: true,
            slug: true,
            name: true,
            method: true,
            url: true,
            enabled: true,
            service: { select: { id: true, slug: true, name: true } },
          },
          orderBy: [{ enabled: 'desc' }, { slug: 'asc' }],
        })
      : [];
    return {
      skills: await publishedSkills(user.id),
      clientName: req.clientName ?? 'Cliente MCP',
      redirectHost: new URL(req.redirectUri).host,
      scopes: req.scopes,
      canGrantAdminTools: user.role === 'admin',
      installations: installations.map(({ toolCache, config, ...i }) => {
        const instEndpointIds = i.transport === 'builtin' ? configuredEndpointIds({ config }) : null;
        return {
          ...i,
          tools: summarizeTools(toolCache?.tools),
          ...(i.transport === 'builtin'
            ? { endpoints: instEndpointIds ? userEndpoints.filter((e) => instEndpointIds.includes(e.id)) : userEndpoints }
            : {}),
        };
      }),
    };
  }

  @Post(':id/approve')
  @HttpCode(200)
  async approve(@CurrentUser() user: User, @Param('id') id: string, @Body(new ZodPipe(approveSchema)) body: z.infer<typeof approveSchema>) {
    const req = await this.pending(id);
    const installationScopes = await normalizeGrantScopes(user.id, body);
    const code = randomToken(32);
    const issued: IssuedCode = {
      ...req,
      userId: user.id,
      installationIds: installationScopes.map((s) => s.installationId),
      installationScopes,
      skillIds: await normalizeSkillIds(user.id, body.skillIds),
      grantName: body.name || req.clientName || 'Cliente OAuth',
      allowAdminTools: user.role === 'admin' && Boolean(body.allowAdminTools),
    };
    await this.redis.client.multi().set(oauthCodeKey(code), JSON.stringify(issued), 'EX', OAUTH_CODE_TTL_SEC).del(oauthRequestKey(id)).exec();
    return { redirectUrl: buildRedirect(req.redirectUri, { code, state: req.state }) };
  }

  @Post(':id/deny')
  @HttpCode(200)
  async deny(@Param('id') id: string) {
    const req = await this.pending(id);
    await this.redis.client.del(oauthRequestKey(id));
    return { redirectUrl: buildRedirect(req.redirectUri, { error: 'access_denied', state: req.state }) };
  }
}
