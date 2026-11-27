import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { decrypt, encrypt, env, prisma, randomToken, safeEqual, sha256, type User } from '@plugway/core';

export const SESSION_COOKIE = 'plugway_session';
const SESSION_DAYS = 30;
const PENDING_MFA_MIN = 10;

export type AuthedRequest = Request & { user?: User; sessionId?: string; sessionMfaPassed?: boolean };

export async function createSession(req: Request, res: Response, user: User, mfaPassed: boolean) {
  const token = randomToken(32);
  const ttl = mfaPassed ? SESSION_DAYS * 86400_000 : PENDING_MFA_MIN * 60_000;
  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: sha256(token),
      mfaPassed,
      ip: req.ip,
      userAgent: req.get('user-agent')?.slice(0, 300),
      expiresAt: new Date(Date.now() + ttl),
    },
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.appUrl.startsWith('https://'),
    sameSite: 'lax',
    path: '/',
    maxAge: ttl,
  });
}

export async function readSession(req: AuthedRequest) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  const session = await prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date() || session.user.suspendedAt) return null;
  if (Date.now() - session.lastSeenAt.getTime() > 3600_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }
  return session;
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/*
 * "Lembrar este computador": pula o MFA por 30 dias neste navegador.
 * O cookie é cifrado (AES-GCM, ENCRYPTION_KEY) e preso ao estado da conta: trocar a senha
 * ou o MFA (desligar/religar) muda o vínculo e invalida todos os computadores lembrados.
 */
export const MFA_TRUST_COOKIE = 'plugway_mfa_trust';
const MFA_TRUST_DAYS = 30;

function trustBinding(user: User) {
  return sha256(`${user.id}|${user.passwordHash}|${user.mfaEnabledAt?.toISOString() ?? ''}`);
}

export function rememberDevice(res: Response, user: User) {
  const ttl = MFA_TRUST_DAYS * 86400_000;
  const value = encrypt(JSON.stringify({ u: user.id, b: trustBinding(user), e: Date.now() + ttl }));
  res.cookie(MFA_TRUST_COOKIE, value, {
    httpOnly: true,
    secure: env.appUrl.startsWith('https://'),
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: ttl,
  });
}

export function isTrustedDevice(req: Request, user: User): boolean {
  const raw = req.cookies?.[MFA_TRUST_COOKIE];
  if (!raw || !user.mfaEnabledAt) return false;
  try {
    const t = JSON.parse(decrypt(raw)) as { u?: string; b?: string; e?: number };
    return t.u === user.id && typeof t.e === 'number' && t.e > Date.now() && typeof t.b === 'string' && safeEqual(t.b, trustBinding(user));
  } catch {
    return false;
  }
}

const PUBLIC = 'plugway:public';
const ALLOW_PENDING_MFA = 'plugway:pendingMfa';
const ADMIN = 'plugway:admin';
/** Rota sem login. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Rota acessível com login aguardando MFA. */
export const PendingMfa = () => SetMetadata(ALLOW_PENDING_MFA, true);
/** Só admin com MFA ativo (RN-09). */
export const AdminOnly = () => SetMetadata(ADMIN, true);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext) {
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [ctx.getHandler(), ctx.getClass()]);
    if (meta<boolean>(PUBLIC)) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const session = await readSession(req);
    if (!session) throw new UnauthorizedException('Faça login');
    if (!session.mfaPassed && !meta<boolean>(ALLOW_PENDING_MFA)) throw new UnauthorizedException('Código MFA pendente');
    req.user = session.user;
    req.sessionId = session.id;
    req.sessionMfaPassed = session.mfaPassed;
    if (meta<boolean>(ADMIN)) {
      if (session.user.role !== 'admin') throw new ForbiddenException('Somente admin');
      if (!session.user.mfaEnabledAt) throw new ForbiddenException('Ative o MFA para acessar o painel admin');
    }
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().user!;
});
