import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { type User } from '@plugway/core';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/session';
import { ZodPipe } from '../common/zod';
import { SkillsService } from './skills.service';

const startImport = z.object({ source: z.string().trim().min(1).max(2048), plugin: z.boolean().optional() }).strict();
const updateSource = startImport.pick({ source: true }).partial();
const publish = z.object({
  revisionId: z.string().uuid(),
  expectedRevisionId: z.string().uuid().nullable(),
  expectedPublicationVersion: z.number().int().nonnegative().max(2147483646),
  skillIds: z.array(z.string().uuid()).min(1).max(2000),
}).strict();
const recordCheck = z.object({
  client: z.enum(['codex', 'claude-code']),
  clientVersion: z.string().trim().min(1).max(80),
  platform: z.string().trim().min(1).max(80),
  action: z.string().trim().min(1).max(200),
  status: z.enum(['passed', 'failed', 'limited']),
  evidence: z.string().trim().min(1).max(3000),
  installer: z.string().trim().max(500),
}).strict();
export type PublishSkills = z.infer<typeof publish>;
export type RecordSkillCheck = z.infer<typeof recordCheck>;

@Controller('skills')
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  @Post('imports')
  @HttpCode(202)
  start(@CurrentUser() user: User, @Body(new ZodPipe(startImport)) input: z.infer<typeof startImport>) {
    return this.skills.enqueue(user.id, input.source, input.plugin);
  }

  @Get('imports/:id')
  job(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.skills.job(user.id, id);
  }

  @Get('packages')
  packages(@CurrentUser() user: User) {
    return this.skills.packages(user.id);
  }

  @Get('packages/:id')
  detail(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.skills.detail(user.id, id);
  }

  @Post('packages/:id/update')
  @HttpCode(202)
  update(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateSource)) input: z.infer<typeof updateSource>) {
    return this.skills.update(user.id, id, input.source);
  }

  @Post('packages/:id/publish')
  @HttpCode(200)
  publish(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(publish)) input: PublishSkills) {
    return this.skills.publish(user.id, id, input);
  }

  @Post('revisions/:id/checks')
  check(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(recordCheck)) input: RecordSkillCheck) {
    return this.skills.check(user.id, id, input);
  }

  @Get('revisions/:id/artifacts/:sha256')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  downloadArtifact(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Param('sha256') hash: string) {
    return this.skills.downloadArtifact(user.id, id, hash);
  }

  @Get('download/:ticket')
  @Public()
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  download(@Param('ticket') ticket: string, @Res({ passthrough: true }) response: Response) {
    return this.skills.download(ticket, response);
  }
}
