import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  OAUTH_CODE_TTL_SEC,
  buildRedirect,
  oauthCodeKey,
  oauthRequestKey,
  prisma,
  randomToken,
  type IssuedCode,
  type PendingAuthorization,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { RedisService } from '../common/redis.service';
import { ZodPipe } from '../common/zod';
import { assertOwnInstallations } from '../grants/grants.controller';

const approveSchema = z.object({
  installationIds: z.array(z.string().uuid()).max(500),
  name: z.string().trim().min(1).max(80).optional(),
});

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
      select: { id: true, slug: true, name: true, status: true, transport: true },
      orderBy: { name: 'asc' },
    });
    return {
      clientName: req.clientName ?? 'Cliente MCP',
      redirectHost: new URL(req.redirectUri).host,
      scopes: req.scopes,
      installations,
    };
  }

  @Post(':id/approve')
  @HttpCode(200)
  async approve(@CurrentUser() user: User, @Param('id') id: string, @Body(new ZodPipe(approveSchema)) body: z.infer<typeof approveSchema>) {
    const req = await this.pending(id);
    const installationIds = await assertOwnInstallations(user.id, body.installationIds);
    const code = randomToken(32);
    const issued: IssuedCode = {
      ...req,
      userId: user.id,
      installationIds,
      grantName: body.name || req.clientName || 'Cliente OAuth',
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
