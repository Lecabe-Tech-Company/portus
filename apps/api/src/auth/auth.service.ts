import { BadRequestException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { toDataURL } from 'qrcode';
import {
  decrypt,
  encrypt,
  env,
  prisma,
  randomToken,
  sha256,
  type AuthTokenType,
  type User,
} from '@plugway/core';
import { MailerService } from '../common/mailer.service';
import { RedisService } from '../common/redis.service';
import { newTotpSecret, totpUri, verifyTotp } from './totp';

const VERIFY_HOURS = 24;
const RESET_HOURS = 1;
const MAX_FAILED = 5;

export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    emailVerified: Boolean(u.emailVerifiedAt),
    mfaEnabled: Boolean(u.mfaEnabledAt),
    createdAt: u.createdAt,
  };
}

function adminEmails() {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly mailer: MailerService,
    private readonly redis: RedisService,
  ) {}

  async limit(key: string, max: number, windowSec: number) {
    if (!(await this.redis.hit(key, max, windowSec))) {
      throw new HttpException('Muitas tentativas. Aguarde alguns minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async issueToken(userId: string, type: AuthTokenType, hours: number) {
    const token = randomToken(32);
    await prisma.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
    await prisma.authToken.create({
      data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + hours * 3600_000) },
    });
    return token;
  }

  private async consumeToken(token: string, type: AuthTokenType) {
    const row = await prisma.authToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.type !== type || row.usedAt || row.expiresAt < new Date()) {
      throw new BadRequestException('Link inválido ou expirado');
    }
    await prisma.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
    return row.userId;
  }

  async register(name: string, email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: normalized } });
    if (existing) {
      // Não revela se o email existe: reenvia a confirmação se ainda pendente.
      if (!existing.emailVerifiedAt) await this.sendVerification(existing);
      return;
    }
    const user = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalized,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        role: adminEmails().includes(normalized) ? 'admin' : 'user',
      },
    });
    await this.sendVerification(user);
  }

  async sendVerification(user: User) {
    const token = await this.issueToken(user.id, 'verify_email', VERIFY_HOURS);
    await this.mailer.sendAction(
      user.email,
      'Confirme seu email no Plugway',
      `Olá, ${user.name}. Confirme seu email para ativar sua conta no Plugway.`,
      'Confirmar email',
      `${env.appUrl}/verify-email?token=${token}`,
    );
  }

  async resendVerification(email: string) {
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (user && !user.emailVerifiedAt) await this.sendVerification(user);
  }

  async verifyEmail(token: string) {
    const userId = await this.consumeToken(token, 'verify_email');
    await prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  }

  /** RN-13: bloqueio progressivo após falhas. */
  async checkPassword(email: string, password: string): Promise<User> {
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    const invalid = new UnauthorizedException('Email ou senha incorretos');
    if (!user) {
      await argon2.hash(password); // tempo constante
      throw invalid;
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException('Conta bloqueada temporariamente. Tente mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!(await argon2.verify(user.passwordHash, password))) {
      const failed = user.failedLogins + 1;
      const lock = failed >= MAX_FAILED ? new Date(Date.now() + Math.min(60, 2 ** (failed - MAX_FAILED)) * 60_000) : null;
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins: failed, lockedUntil: lock } });
      throw invalid;
    }
    if (user.failedLogins || user.lockedUntil) {
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    }
    if (user.suspendedAt) throw new UnauthorizedException('Conta suspensa');
    if (!user.emailVerifiedAt) throw new UnauthorizedException({ message: 'Confirme seu email antes de entrar', code: 'email_unverified' });
    // Email adicionado ao ADMIN_EMAILS depois do cadastro: promove no próximo login (email já verificado).
    if (user.role !== 'admin' && adminEmails().includes(user.email)) {
      return prisma.user.update({ where: { id: user.id }, data: { role: 'admin' } });
    }
    return user;
  }

  /** TOTP ou recovery code. Consome o recovery code usado. */
  async verifySecondFactor(user: User, code: string): Promise<boolean> {
    if (!user.mfaSecret || !user.mfaEnabledAt) return false;
    const clean = code.replace(/\s|-/g, '');
    if (/^\d{6}$/.test(clean)) {
      const key = `totp-used:${user.id}:${clean}`;
      if (!verifyTotp(decrypt(user.mfaSecret), clean)) return false;
      // Anti-replay do mesmo código na janela.
      const fresh = await this.redis.client.set(key, '1', 'EX', 90, 'NX');
      return fresh === 'OK';
    }
    const hash = sha256(clean.toLowerCase());
    if (!user.recoveryCodes.includes(hash)) return false;
    await prisma.user.update({
      where: { id: user.id },
      data: { recoveryCodes: user.recoveryCodes.filter((c) => c !== hash) },
    });
    return true;
  }

  async startMfaSetup(user: User) {
    if (user.mfaEnabledAt) throw new BadRequestException('MFA já está ativo');
    const secret = newTotpSecret();
    await prisma.user.update({ where: { id: user.id }, data: { mfaSecret: encrypt(secret) } });
    const uri = totpUri(secret, user.email);
    return { secret, uri, qr: await toDataURL(uri, { margin: 1, width: 220 }) };
  }

  async enableMfa(user: User, code: string) {
    if (user.mfaEnabledAt) throw new BadRequestException('MFA já está ativo');
    if (!user.mfaSecret || !verifyTotp(decrypt(user.mfaSecret), code.trim())) {
      throw new BadRequestException({ message: 'Código inválido', fields: { code: 'Código inválido' } });
    }
    const codes = Array.from({ length: 10 }, () => randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, 'x').slice(0, 10));
    await prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabledAt: new Date(), recoveryCodes: codes.map((c) => sha256(c)) },
    });
    return codes;
  }

  async disableMfa(user: User, password: string, code: string) {
    if (!(await argon2.verify(user.passwordHash, password))) throw new UnauthorizedException('Senha incorreta');
    if (!(await this.verifySecondFactor(user, code))) throw new UnauthorizedException('Código inválido');
    if (user.role === 'admin') throw new BadRequestException('Admin precisa manter o MFA ativo');
    await prisma.user.update({ where: { id: user.id }, data: { mfaEnabledAt: null, mfaSecret: null, recoveryCodes: [] } });
  }

  async requestPasswordReset(email: string) {
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user || user.suspendedAt) return;
    const token = await this.issueToken(user.id, 'reset_password', RESET_HOURS);
    await this.mailer.sendAction(
      user.email,
      'Redefinir sua senha do Plugway',
      'Recebemos um pedido para redefinir a senha da sua conta.',
      'Redefinir senha',
      `${env.appUrl}/reset-password?token=${token}`,
    );
  }

  async resetPassword(token: string, password: string) {
    const userId = await this.consumeToken(token, 'reset_password');
    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        failedLogins: 0,
        lockedUntil: null,
        emailVerifiedAt: new Date(),
      },
    });
    // Troca de senha derruba todas as sessões.
    await prisma.session.deleteMany({ where: { userId } });
  }

  async changePassword(user: User, current: string, next: string, keepSessionId: string) {
    if (!(await argon2.verify(user.passwordHash, current))) {
      throw new BadRequestException({ message: 'Senha atual incorreta', fields: { currentPassword: 'Senha atual incorreta' } });
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await argon2.hash(next, { type: argon2.argon2id }) } });
    await prisma.session.deleteMany({ where: { userId: user.id, NOT: { id: keepSessionId } } });
  }
}
