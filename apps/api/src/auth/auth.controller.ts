import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { prisma, sha256, type User } from '@plugway/core';
import { ZodPipe } from '../common/zod';
import {
  CurrentUser,
  PendingMfa,
  Public,
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  isTrustedDevice,
  readSession,
  rememberDevice,
  type AuthedRequest,
} from '../common/session';
import { AuthService, publicUser } from './auth.service';

const password = z.string().min(10, 'Mínimo de 10 caracteres').max(200);
const email = z.string().trim().email('Email inválido').max(200);
const registerSchema = z.object({ name: z.string().trim().min(2, 'Informe seu nome').max(120), email, password });
const loginSchema = z.object({ email, password: z.string().min(1).max(200) });
const codeSchema = z.object({ code: z.string().trim().min(6).max(32) });
const mfaVerifySchema = codeSchema.extend({ remember: z.boolean().default(false) });
const tokenSchema = z.object({ token: z.string().min(10).max(200) });
const emailSchema = z.object({ email });
const resetSchema = z.object({ token: z.string().min(10).max(200), password });
const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });
const disableMfaSchema = z.object({ password: z.string().min(1), code: z.string().trim().min(6).max(32) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @HttpCode(202)
  async register(@Req() req: Request, @Body(new ZodPipe(registerSchema)) body: z.infer<typeof registerSchema>) {
    await this.auth.limit(`register:${req.ip}`, 10, 3600);
    await this.auth.register(body.name, body.email, body.password);
    return { ok: true };
  }

  @Public()
  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body(new ZodPipe(tokenSchema)) body: z.infer<typeof tokenSchema>) {
    await this.auth.verifyEmail(body.token);
    return { ok: true };
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(202)
  async resend(@Req() req: Request, @Body(new ZodPipe(emailSchema)) body: z.infer<typeof emailSchema>) {
    await this.auth.limit(`resend:${req.ip}`, 5, 3600);
    await this.auth.limit(`resend-email:${body.email.toLowerCase()}`, 3, 3600);
    await this.auth.resendVerification(body.email);
    return { ok: true };
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>,
  ) {
    await this.auth.limit(`login-ip:${req.ip}`, 30, 900);
    await this.auth.limit(`login-email:${body.email.toLowerCase()}`, 10, 900);
    const user = await this.auth.checkPassword(body.email, body.password);
    // Computador lembrado (até 30 dias) pula o segundo fator.
    const mfa = Boolean(user.mfaEnabledAt) && !isTrustedDevice(req, user);
    await createSession(req, res, user, !mfa);
    return { mfaRequired: mfa, user: mfa ? undefined : publicUser(user) };
  }

  @PendingMfa()
  @Post('mfa/verify')
  @HttpCode(200)
  async mfaVerify(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: User,
    @Body(new ZodPipe(mfaVerifySchema)) body: z.infer<typeof mfaVerifySchema>,
  ) {
    await this.auth.limit(`mfa:${user.id}`, 8, 900);
    if (!(await this.auth.verifySecondFactor(user, body.code))) throw new UnauthorizedException('Código inválido');
    if (body.remember) rememberDevice(res, user);
    // Troca a sessão pendente por uma sessão completa.
    await prisma.session.delete({ where: { id: req.sessionId! } });
    await createSession(req, res, user, true);
    return { user: publicUser(user) };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
    clearSessionCookie(res);
    return { ok: true };
  }

  @Public()
  @Get('me')
  async me(@Req() req: AuthedRequest) {
    const session = await readSession(req);
    if (!session) throw new UnauthorizedException('Faça login');
    if (!session.mfaPassed) return { mfaPending: true };
    return { user: publicUser(session.user) };
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(202)
  async forgot(@Req() req: Request, @Body(new ZodPipe(emailSchema)) body: z.infer<typeof emailSchema>) {
    await this.auth.limit(`forgot:${req.ip}`, 5, 3600);
    await this.auth.limit(`forgot-email:${body.email.toLowerCase()}`, 3, 3600);
    await this.auth.requestPasswordReset(body.email);
    return { ok: true };
  }

  @Public()
  @Post('password/reset')
  @HttpCode(200)
  async reset(@Body(new ZodPipe(resetSchema)) body: z.infer<typeof resetSchema>) {
    await this.auth.resetPassword(body.token, body.password);
    return { ok: true };
  }

  @Post('password/change')
  @HttpCode(200)
  async change(
    @Req() req: AuthedRequest,
    @CurrentUser() user: User,
    @Body(new ZodPipe(changePasswordSchema)) body: z.infer<typeof changePasswordSchema>,
  ) {
    await this.auth.changePassword(user, body.currentPassword, body.newPassword, req.sessionId!);
    return { ok: true };
  }

  @Post('mfa/setup')
  @HttpCode(200)
  setup(@CurrentUser() user: User) {
    return this.auth.startMfaSetup(user);
  }

  @Post('mfa/enable')
  @HttpCode(200)
  async enable(@CurrentUser() user: User, @Body(new ZodPipe(codeSchema)) body: z.infer<typeof codeSchema>) {
    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return { recoveryCodes: await this.auth.enableMfa(fresh, body.code) };
  }

  @Post('mfa/disable')
  @HttpCode(200)
  async disable(@CurrentUser() user: User, @Body(new ZodPipe(disableMfaSchema)) body: z.infer<typeof disableMfaSchema>) {
    await this.auth.disableMfa(user, body.password, body.code);
    return { ok: true };
  }
}
