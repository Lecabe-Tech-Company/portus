import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { connectorLogoSchema, discoverOAuthPin, encrypt, officialConnectorStatus, logUpstreamError, prisma, publicUpstreamError, remotePool, stopStdio, type TemplateStatus, type User } from '@plugway/core';
import { AdminOnly, CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';
import { publicTemplate, templateSelect } from '../catalog/catalog.controller';

const OFFICIAL_READ_ONLY = 'Conectores oficiais são definidos no código do Plugway e não podem ser alterados pelo painel.';

const reviewSchema = z.object({ note: z.string().trim().max(2000).optional() });
const oauthClientSchema = z.object({
  clientId: z.string().trim().max(500).nullable(),
  clientSecret: z.string().max(2000).optional(),
  scopes: z.string().trim().max(1000).regex(/^[\w:./ -]*$/, 'Escopos inválidos').nullable().optional(),
});
const templateLogoSchema = z.object({
  logoUrl: connectorLogoSchema.nullable(),
});

@AdminOnly()
@Controller('admin')
export class AdminController {
  @Get('templates')
  async templates(@Query('status') status?: TemplateStatus) {
    const rows = await prisma.template.findMany({
      where: status ? { status } : {},
      select: { ...templateSelect, author: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: status === 'pending' ? 'asc' : 'desc' },
      take: 500,
    });
    return rows.map(publicTemplate);
  }

  @Post('templates/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() admin: User, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewSchema)) body: z.infer<typeof reviewSchema>) {
    return this.review(admin, id, 'approved', body.note);
  }

  @Post('templates/:id/reject')
  @HttpCode(200)
  reject(@CurrentUser() admin: User, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewSchema)) body: z.infer<typeof reviewSchema>) {
    if (!body.note) throw new BadRequestException({ message: 'Explique o motivo', fields: { note: 'Explique o motivo da rejeição' } });
    return this.review(admin, id, 'rejected', body.note);
  }

  private async review(admin: User, id: string, status: TemplateStatus, note?: string) {
    const t = await prisma.template.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Template não encontrado');
    if (t.transport === 'builtin') throw new BadRequestException('Tools oficiais do Plugway não podem ser recusadas');
    if (t.official) throw new BadRequestException(OFFICIAL_READ_ONLY);
    const updated = await prisma.template.update({
      where: { id },
      data: { status, reviewNote: note ?? null, reviewedById: admin.id, reviewedAt: new Date() },
      select: templateSelect,
    });
    return publicTemplate(updated);
  }

  /** SPEC §9.2: client OAuth estático para provedores sem DCR. */
  @Patch('templates/:id/oauth-client')
  async oauthClient(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(oauthClientSchema)) body: z.infer<typeof oauthClientSchema>) {
    const current = await prisma.template.findUnique({ where: { id }, select: { url: true, oauthClientId: true, oauthTokenEndpoint: true, official: true } });
    if (!current) throw new NotFoundException('Template não encontrado');
    if (current.official) throw new BadRequestException(OFFICIAL_READ_ONLY);
    // RN-OC-047: app OAuth do Plugway só em conector oficial. Na comunidade, o app existente pode ser removido ou
    // ter os escopos ajustados, mas não se cadastra nem se troca o client.
    if (body.clientId !== null && body.clientId !== current.oauthClientId) {
      throw new BadRequestException('O app OAuth do Plugway só existe em conectores oficiais (definidos no código). Para este conector, cada usuário usa o próprio app.');
    }
    // RN-OC-001: o client estático só vale com o servidor de autorização fixado. Trocar o client refaz o pin.
    let pin: { oauthIssuer: string | null; oauthAuthorizationEndpoint: string | null; oauthTokenEndpoint: string | null } | undefined;
    if (body.clientId === null) pin = { oauthIssuer: null, oauthAuthorizationEndpoint: null, oauthTokenEndpoint: null };
    else if (body.clientId !== current.oauthClientId || !current.oauthTokenEndpoint) {
      if (!current.url) throw new BadRequestException('Template sem URL não usa OAuth');
      try {
        const found = await discoverOAuthPin(current.url);
        pin = { oauthIssuer: found.issuer, oauthAuthorizationEndpoint: found.authorizationEndpoint, oauthTokenEndpoint: found.tokenEndpoint };
      } catch (err) {
        logUpstreamError(`pin do template ${id}`, err);
        throw new BadRequestException({ message: `Não foi possível descobrir o servidor de autorização do conector (${publicUpstreamError(err).code}). O app OAuth não foi salvo.` });
      }
    }
    const updated = await prisma.template.update({
      where: { id },
      data: {
        ...(pin ?? {}),
        oauthClientId: body.clientId,
        ...(body.scopes !== undefined ? { oauthScopes: body.scopes || null } : {}),
        ...(body.clientId === null ? { oauthClientSecret: null } : body.clientSecret ? { oauthClientSecret: encrypt(body.clientSecret) } : {}),
      },
      select: templateSelect,
    });
    return publicTemplate(updated);
  }

  /** Atualiza ou remove o logo de um conector do catálogo. */
  @Patch('templates/:id/logo')
  async updateLogo(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(templateLogoSchema)) body: z.infer<typeof templateLogoSchema>) {
    const t = await prisma.template.findUnique({ where: { id }, select: { id: true, official: true } });
    if (!t) throw new NotFoundException('Template não encontrado');
    if (t.official) throw new BadRequestException(OFFICIAL_READ_ONLY);
    const updated = await prisma.template.update({
      where: { id },
      data: { logoUrl: body.logoUrl },
      select: templateSelect,
    });
    return publicTemplate(updated);
  }

  /** Remove um template do catálogo e desconecta/remove instalações vinculadas. */
  @Delete('templates/:id')
  @HttpCode(200)
  async removeTemplate(@Param('id', ParseUUIDPipe) id: string) {
    const t = await prisma.template.findUnique({ where: { id }, select: { id: true, transport: true, official: true } });
    if (!t) throw new NotFoundException('Template não encontrado');
    if (t.transport === 'builtin') throw new BadRequestException('Tools oficiais do Plugway não podem ser excluídas');
    if (t.official) throw new BadRequestException(OFFICIAL_READ_ONLY);
    const insts = await prisma.installation.findMany({ where: { templateId: id }, select: { id: true, transport: true } });
    await Promise.all(insts.map((i) => (i.transport === 'stdio' ? stopStdio(i.id) : remotePool.drop(i.id))));
    await prisma.$transaction([
      prisma.installation.deleteMany({ where: { templateId: id } }),
      prisma.template.delete({ where: { id } }),
    ]);
    return { ok: true, removedInstallations: insts.length };
  }

  /** RN-OC-046: situação dos conectores oficiais neste ambiente (só nomes de variáveis, nunca valores). */
  @Get('official-connectors')
  officialConnectors() {
    return officialConnectorStatus();
  }

  @Get('users')
  async users(@Query('q') q?: string) {
    const users = await prisma.user.findMany({
      where: q ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {},
      select: {
        id: true, email: true, name: true, role: true, emailVerifiedAt: true, mfaEnabledAt: true, suspendedAt: true, createdAt: true,
        _count: { select: { installations: true, grants: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return users.map(({ _count, ...u }) => ({ ...u, installations: _count.installations, grants: _count.grants }));
  }

  /** RN-12: suspensão derruba sessões, credenciais param de funcionar e processos são encerrados. */
  @Post('users/:id/suspend')
  @HttpCode(200)
  async suspend(@CurrentUser() admin: User, @Param('id', ParseUUIDPipe) id: string) {
    if (id === admin.id) throw new BadRequestException('Você não pode suspender a própria conta');
    await prisma.user.update({ where: { id }, data: { suspendedAt: new Date() } });
    await prisma.session.deleteMany({ where: { userId: id } });
    const stdio = await prisma.installation.findMany({ where: { userId: id, transport: 'stdio' }, select: { id: true } });
    await Promise.all(stdio.map((i) => stopStdio(i.id)));
    return { ok: true };
  }

  @Post('users/:id/unsuspend')
  @HttpCode(200)
  async unsuspend(@Param('id', ParseUUIDPipe) id: string) {
    await prisma.user.update({ where: { id }, data: { suspendedAt: null } });
    return { ok: true };
  }

  @Get('stats')
  async stats() {
    const since = new Date(Date.now() - 86400_000);
    const [users, installations, pending, calls24h] = await Promise.all([
      prisma.user.count(),
      prisma.installation.count(),
      prisma.template.count({ where: { status: 'pending' } }),
      prisma.callLog.count({ where: { createdAt: { gte: since } } }),
    ]);
    return { users, installations, pendingTemplates: pending, calls24h };
  }
}
