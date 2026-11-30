import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  SLUG_RE,
  assertPublicUrl,
  prisma,
  refreshUserBuiltinInstallations,
  type RestService,
  type User,
} from '@plugway/core';

export interface CreateRestServiceInput {
  slug: string;
  name: string;
  description: string;
  baseUrl?: string | null;
  docsUrl?: string | null;
  sourceFormat?: string | null;
}

export interface UpdateRestServiceInput {
  slug?: string;
  name?: string;
  description?: string;
  baseUrl?: string | null;
  docsUrl?: string | null;
}

type ServiceWithCounts = RestService & {
  endpoints?: { enabled: boolean }[];
};

@Injectable()
export class RestServicesService {
  private async owned(user: User, id: string): Promise<ServiceWithCounts> {
    const svc = await prisma.restService.findFirst({
      where: { id, userId: user.id },
      include: { endpoints: { select: { enabled: true } } },
    });
    if (!svc) throw new NotFoundException('Serviço não encontrado');
    return svc;
  }

  private assertSlug(slug: string) {
    if (!SLUG_RE.test(slug)) {
      throw new BadRequestException({
        message: 'Slug inválido',
        fields: { slug: 'Use 2–40 letras minúsculas, números ou hífen' },
      });
    }
  }

  private async normalizeOptionalUrl(field: 'baseUrl' | 'docsUrl', raw: string | null | undefined): Promise<string | null> {
    if (raw === undefined || raw === null) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = await assertPublicUrl(trimmed);
      return parsed.toString().replace(/\/+$/, '');
    } catch (err) {
      throw new BadRequestException({
        message: 'URL inválida',
        fields: { [field]: (err as Error).message },
      });
    }
  }

  private serialize(svc: ServiceWithCounts) {
    const endpoints = svc.endpoints ?? [];
    return {
      id: svc.id,
      slug: svc.slug,
      name: svc.name,
      description: svc.description,
      baseUrl: svc.baseUrl,
      docsUrl: svc.docsUrl,
      sourceFormat: svc.sourceFormat,
      endpointCount: endpoints.length,
      activeEndpointCount: endpoints.filter((e) => e.enabled).length,
      createdAt: svc.createdAt,
      updatedAt: svc.updatedAt,
    };
  }

  async list(user: User) {
    const rows = await prisma.restService.findMany({
      where: { userId: user.id },
      include: { endpoints: { select: { enabled: true } } },
      orderBy: [{ name: 'asc' }, { slug: 'asc' }],
    });
    return rows.map((r) => this.serialize(r));
  }

  async get(user: User, id: string) {
    const svc = await this.owned(user, id);
    return this.serialize(svc);
  }

  async create(user: User, input: CreateRestServiceInput) {
    this.assertSlug(input.slug);
    const existing = await prisma.restService.findUnique({
      where: { userId_slug: { userId: user.id, slug: input.slug } },
    });
    if (existing) {
      throw new ConflictException({
        message: 'Slug já usado',
        fields: { slug: 'Você já tem um serviço com este slug' },
      });
    }

    const baseUrl = await this.normalizeOptionalUrl('baseUrl', input.baseUrl);
    const docsUrl = await this.normalizeOptionalUrl('docsUrl', input.docsUrl);

    const created = await prisma.restService.create({
      data: {
        userId: user.id,
        slug: input.slug,
        name: input.name,
        description: input.description,
        baseUrl,
        docsUrl,
        sourceFormat: input.sourceFormat?.trim() || null,
      },
      include: { endpoints: { select: { enabled: true } } },
    });
    return this.serialize(created);
  }

  async update(user: User, id: string, input: UpdateRestServiceInput) {
    const svc = await this.owned(user, id);
    const data: {
      slug?: string;
      name?: string;
      description?: string;
      baseUrl?: string | null;
      docsUrl?: string | null;
    } = {};

    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;

    if (input.slug !== undefined && input.slug !== svc.slug) {
      this.assertSlug(input.slug);
      const clash = await prisma.restService.findUnique({
        where: { userId_slug: { userId: user.id, slug: input.slug } },
      });
      if (clash) {
        throw new ConflictException({
          message: 'Slug já usado',
          fields: { slug: 'Você já tem um serviço com este slug' },
        });
      }
      data.slug = input.slug;
    }

    if (input.baseUrl !== undefined) {
      data.baseUrl = await this.normalizeOptionalUrl('baseUrl', input.baseUrl);
    }
    if (input.docsUrl !== undefined) {
      data.docsUrl = await this.normalizeOptionalUrl('docsUrl', input.docsUrl);
    }

    const updated = await prisma.restService.update({
      where: { id },
      data,
      include: { endpoints: { select: { enabled: true } } },
    });

    if (data.slug !== undefined || data.name !== undefined) {
      await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
    }
    return this.serialize(updated);
  }

  async remove(user: User, id: string, deleteEndpoints = false) {
    await this.owned(user, id);
    if (deleteEndpoints) {
      await prisma.$transaction([
        prisma.restEndpoint.deleteMany({ where: { userId: user.id, serviceId: id } }),
        prisma.restService.delete({ where: { id } }),
      ]);
    } else {
      await prisma.restService.delete({ where: { id } });
    }
    await refreshUserBuiltinInstallations(user.id).catch(() => undefined);
  }
}
