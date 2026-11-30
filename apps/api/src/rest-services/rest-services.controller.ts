import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { User } from '@plugway/core';
import { CurrentUser } from '../common/session';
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
