import { BadRequestException, Body, Controller, Get, Logger, NotFoundException, OnModuleInit, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  SLUG_RE,
  assertPublicUrl,
  configSchemaSchema,
  connectorLogoSchema,
  SETUP_GUIDE_MAX,
  USAGE_GUIDE_MAX,
  VIDEO_URL_MAX,
  backfillTemplateOAuthPins,
  isReservedOfficialSlug,
  officialAvailable,
  officialUsesAutomaticOAuth,
  syncOfficialConnectors,
  normalizeVideoUrl,
  ensureBuiltinTemplates,
  isBarePackageRef,
  prisma,
  resolvePackageRef,
  validatePackageRef,
  type Prisma,
  type User,
} from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';

const submitSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    slug: z.string().trim().toLowerCase().regex(SLUG_RE, 'Use 2–40 letras minúsculas, números ou hífen'),
    description: z.string().trim().max(2000).default(''),
    logoUrl: connectorLogoSchema.nullable().optional(),
    transport: z.enum(['stdio', 'http', 'sse']),
    runtime: z.enum(['node', 'python']).optional(),
    command: z.string().trim().max(120).regex(/^[\w.-]*$/, 'Comando inválido').optional(),
    args: z.array(z.string().max(500)).max(30).default([]),
    packageRef: z.string().trim().max(300).optional(),
    url: z.string().trim().url().max(2000).optional(),
    configSchema: configSchemaSchema.default([]),
    upstreamAuth: z.enum(['none', 'headers', 'oauth']).default('none'),
    oauthScopes: z.string().trim().max(1000).regex(/^[\w:./ -]*$/, 'Escopos inválidos').optional(),
    visibility: z.enum(['public', 'private']).default('public'),
    supersedesId: z.string().uuid().optional(),
    // OC-02: guias e vídeo, moderados junto com o template (RN-OC-010).
    setupGuide: z.string().max(SETUP_GUIDE_MAX, `Até ${SETUP_GUIDE_MAX} caracteres`).optional(),
    usageGuide: z.string().max(USAGE_GUIDE_MAX, `Até ${USAGE_GUIDE_MAX} caracteres`).optional(),
    videoUrl: z.string().trim().max(VIDEO_URL_MAX).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.transport === 'stdio') {
      if (!v.runtime) ctx.addIssue({ code: 'custom', path: ['runtime'], message: 'Escolha o runtime' });
      if (!v.packageRef) ctx.addIssue({ code: 'custom', path: ['packageRef'], message: 'Informe o pacote' });
      else if (v.runtime && !isBarePackageRef(v.runtime, v.packageRef)) {
        const err = validatePackageRef(v.runtime, v.packageRef);
        if (err) ctx.addIssue({ code: 'custom', path: ['packageRef'], message: err });
      }
      if (v.upstreamAuth === 'oauth') ctx.addIssue({ code: 'custom', path: ['upstreamAuth'], message: 'OAuth só vale para MCP remoto' });
    } else if (!v.url) {
      ctx.addIssue({ code: 'custom', path: ['url'], message: 'Informe a URL do MCP' });
    }
  });

export const templateSelect = {
  id: true,
  name: true,
  slug: true,
  category: true,
  description: true,
  logoUrl: true,
  transport: true,
  runtime: true,
  command: true,
  args: true,
  packageRef: true,
  url: true,
  configSchema: true,
  upstreamAuth: true,
  visibility: true,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  supersedesId: true,
  oauthClientId: true,
  oauthScopes: true,
  setupGuide: true,
  usageGuide: true,
  videoUrl: true,
  official: true,
  oauthTokenEndpoint: true,
  createdAt: true,
  author: { select: { id: true, name: true } },
  _count: { select: { installations: true } },
} satisfies Prisma.TemplateSelect;

@Controller()
export class CatalogController implements OnModuleInit {
  private readonly log = new Logger('Catalog');

  async onModuleInit() {
    await ensureBuiltinTemplates().catch((err) => this.log.warn(`builtin templates seed: ${err}`));
    // RN-OC-001: templates legados com app OAuth e sem servidor de autorização fixado.
    void backfillTemplateOAuthPins((msg) => this.log.log(msg)).catch((err) => this.log.warn(`oauth pin backfill: ${err}`));
    // OC-03 / RN-OC-042: conectores oficiais definidos no código.
    void syncOfficialConnectors((msg) => this.log.log(msg)).catch((err) => this.log.warn(`official connectors sync: ${err}`));
  }

  /** Catálogo: aprovados públicos + privados do usuário, só a versão mais nova de cada linha. */
  @Get('catalog')
  async catalog(@CurrentUser() user: User, @Query('q') q?: string) {
    const term = q?.trim();
    const rows = await prisma.template.findMany({
      where: {
        status: 'approved',
        OR: [{ visibility: 'public' }, { authorId: user.id }],
        // Versões substituídas por um oficial entram na consulta e saem abaixo se o oficial estiver disponível.
        supersededBy: { none: { status: 'approved', official: false } },
        ...(term
          ? { AND: [{ OR: [{ name: { contains: term, mode: 'insensitive' } }, { description: { contains: term, mode: 'insensitive' } }, { slug: { contains: term } }] }] }
          : {}),
      },
      select: { ...templateSelect, supersededBy: { where: { status: 'approved', official: true }, select: { slug: true, official: true, oauthTokenEndpoint: true } } },
      orderBy: [{ official: 'desc' }, { installations: { _count: 'desc' } }, { name: 'asc' }],
      take: 200,
    });
    const visible = rows.filter(({ supersededBy, ...t }) =>
      t.official
        ? supersededBy.length === 0 && officialAvailable(t)
        : !supersededBy.some(officialAvailable));
    // Tools oficiais do Plugway primeiro, depois os conectores oficiais (RN-OC-043).
    // Oficial sem credencial ou sem servidor de autorização fixado fica oculto neste ambiente (RN-OC-046).
    const rank = (t: (typeof visible)[number]) => (t.transport === 'builtin' ? 2 : t.official ? 1 : 0);
    return visible.sort((a, b) => rank(b) - rank(a)).map(({ supersededBy: _s, ...t }) => publicTemplate(t));
  }

  @Get('catalog/:id')
  async item(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    const t = await prisma.template.findFirst({
      where: { id, status: 'approved', OR: [{ visibility: 'public' }, { authorId: user.id }] },
      select: templateSelect,
    });
    if (!t || !officialAvailable(t)) throw new NotFoundException('Template não encontrado');
    return publicTemplate(t);
  }

  @Get('templates/mine')
  async mine(@CurrentUser() user: User) {
    const rows = await prisma.template.findMany({ where: { authorId: user.id }, select: templateSelect, orderBy: { createdAt: 'desc' } });
    return rows.map(publicTemplate);
  }

  /** CU-06: submissão vai para a fila do admin. Admin publica direto. */
  @Post('templates')
  async submit(@CurrentUser() user: User, @Body(new ZodPipe(submitSchema)) body: z.infer<typeof submitSchema>) {
    if (body.url) {
      try {
        await assertPublicUrl(body.url);
      } catch (err) {
        throw new BadRequestException({ message: 'URL inválida', fields: { url: (err as Error).message } });
      }
    }
    if (body.transport === 'stdio' && body.runtime && body.packageRef) {
      // Sem versão: fixa a última publicada agora (RN-02 continua valendo no template).
      try {
        body.packageRef = await resolvePackageRef(body.runtime, body.packageRef);
      } catch (err) {
        throw new BadRequestException({ message: 'Pacote inválido', fields: { packageRef: (err as Error).message } });
      }
      const err = validatePackageRef(body.runtime, body.packageRef);
      if (err) throw new BadRequestException({ message: 'Pacote inválido', fields: { packageRef: err } });
    }
    // RN-OC-044: slugs dos oficiais são reservados e oficiais não recebem versão pela comunidade.
    if (isReservedOfficialSlug(body.slug)) {
      throw new BadRequestException({ message: 'Slug reservado', fields: { slug: 'Este slug pertence a um conector oficial do Plugway' } });
    }
    let videoUrl: string | null = null;
    if (body.videoUrl) {
      try {
        videoUrl = normalizeVideoUrl(body.videoUrl);
      } catch (err) {
        throw new BadRequestException({ message: 'Vídeo inválido', fields: { videoUrl: (err as Error).message } });
      }
    }
    let category: string | undefined;
    if (body.supersedesId) {
      const prev = await prisma.template.findUnique({ where: { id: body.supersedesId } });
      if (!prev || prev.official || (prev.authorId !== user.id && user.role !== 'admin')) throw new BadRequestException('Versão anterior inválida');
      category = prev.category;
    }
    const isAdmin = user.role === 'admin';
    const t = await prisma.template.create({
      data: {
        ...body,
        setupGuide: body.setupGuide?.trim() || null,
        usageGuide: body.usageGuide?.trim() || null,
        videoUrl,
        category,
        logoUrl: body.logoUrl ?? null,
        runtime: body.transport === 'stdio' ? body.runtime : null,
        packageRef: body.transport === 'stdio' ? body.packageRef : null,
        url: body.transport === 'stdio' ? null : body.url,
        configSchema: body.configSchema,
        authorId: user.id,
        status: isAdmin ? 'approved' : 'pending',
        ...(isAdmin ? { reviewedById: user.id, reviewedAt: new Date() } : {}),
      },
      select: templateSelect,
    });
    return publicTemplate(t);
  }
}

export function publicTemplate(t: Prisma.TemplateGetPayload<{ select: typeof templateSelect }>) {
  const { _count, oauthClientId, oauthTokenEndpoint: _pin, ...rest } = t;
  return { ...rest, installCount: _count.installations, hasStaticOAuthClient: Boolean(oauthClientId) || (t.official && !officialUsesAutomaticOAuth(t.slug)) };
}
