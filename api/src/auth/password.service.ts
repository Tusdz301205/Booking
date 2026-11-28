import { BadRequestException, Injectable, OnModuleDestroy, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from './mail.service.js';
import { AuthService, hashPassword } from './auth.service.js';
import { TokenService } from './token.service.js';

@Injectable()
export class PasswordService implements OnModuleDestroy {
  private pending = new Set<Promise<void>>();
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly auth: AuthService, private readonly tokens: TokenService) {}

  async change(accessToken: string, currentPassword: string, newPassword: string) {
    let claims: { sub: string; sid: string };
    try { claims = this.tokens.verifyAccess(accessToken); } catch { throw new UnauthorizedException('Invalid session'); }
    const candidate = await this.prisma.client.user.findUnique({ where: { id: claims.sub } });
    if (!candidate || !await this.auth.verifyPassword(currentPassword, candidate.passwordHash)) throw new UnauthorizedException('Invalid credentials');
    const passwordHash = await hashPassword(newPassword);
    return this.prisma.client.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${claims.sub}::uuid FOR UPDATE`;
      const session = await tx.userSession.findUnique({ where: { id: claims.sid }, include: { user: true } });
      if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt <= new Date() || !session.user.isActive || session.user.deletedAt || session.user.passwordHash !== candidate.passwordHash) throw new UnauthorizedException('Invalid session');
      const now = new Date();
      await tx.user.update({ where: { id: claims.sub }, data: { passwordHash } });
      await tx.userSession.updateMany({ where: { userId: claims.sub, revokedAt: null }, data: { revokedAt: now } });
      await tx.accountToken.updateMany({ where: { userId: claims.sub, type: 'RESET_PASSWORD', consumedAt: null }, data: { consumedAt: now } });
      await tx.passwordResetCode.updateMany({where:{userId:claims.sub,consumedAt:null},data:{consumedAt:now}});
      await tx.auditLog.create({ data: { actorId: claims.sub, action: 'AUTH_PASSWORD_CHANGE', entityType: 'User', entityId: claims.sub } });
      return { success: true };
    });
  }

  async requestReset(email: string) {
    const user = await this.prisma.client.user.findUnique({ where: { email } });
    if (user?.isActive && !user.deletedAt) {
      const token = randomBytes(32).toString('hex');
      await this.prisma.client.accountToken.create({ data: { userId: user.id, type: 'RESET_PASSWORD', tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now()+15*60000) } });
      // SMTP latency/errors do not alter the public account-existence response.
      // Delivery is attempted immediately; failed delivery requires a new request.
      const job = this.mail.sendPasswordReset(email,token).catch(() => { /* No credential or account-existence logging. */ });
      this.pending.add(job);void job.finally(() => this.pending.delete(job));
    }
    return { accepted: true };
  }

  async reset(token: string, newPassword: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const candidate = await this.prisma.client.accountToken.findUnique({ where: { tokenHash } });
    if (!candidate || candidate.type !== 'RESET_PASSWORD') throw new BadRequestException('Invalid or expired reset token');
    const passwordHash = await hashPassword(newPassword);
    return this.prisma.client.$transaction(async tx => {
      // User-first locking serializes all password changes and session creation.
      await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.userId}::uuid FOR UPDATE`;
      const current = await tx.accountToken.findUnique({ where: { id: candidate.id }, include: { user: true } });
      if (!current || current.consumedAt || current.expiresAt <= new Date() || !current.user.isActive || current.user.deletedAt) throw new BadRequestException('Invalid or expired reset token');
      const now = new Date();
      await tx.user.update({ where: { id: current.userId }, data: { passwordHash, isEmailVerified: true } });
      await tx.accountToken.updateMany({ where: { userId: current.userId, type: 'RESET_PASSWORD', consumedAt: null }, data: { consumedAt: now } });
      await tx.passwordResetCode.updateMany({where:{userId:current.userId,consumedAt:null},data:{consumedAt:now}});
      await tx.userSession.updateMany({ where: { userId: current.userId, revokedAt: null }, data: { revokedAt: now } });
      await tx.auditLog.create({ data: { actorId: current.userId, action: 'AUTH_PASSWORD_RESET', entityType: 'User', entityId: current.userId } });
      return { success: true };
    });
  }

  async onModuleDestroy() { await Promise.all(this.pending); }
}
