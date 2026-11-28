import { BadRequestException, Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashPassword } from './auth.service.js';
import { MailService } from './mail.service.js';
import type { RegisterCustomerDto } from './dto/auth.dto.js';
import { consumeSecurityBudget, securityHash } from './security-budget.js';

@Injectable()
export class RegistrationService implements OnModuleDestroy {
  private readonly pending = new Set<Promise<void>>();
  private readonly logger = new Logger(RegistrationService.name);
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService) { prisma.beforeDisconnect(() => this.onModuleDestroy()); }

  async request(dto: RegisterCustomerDto) {
    try { this.mail.assertConfigured(); } catch { throw new ServiceUnavailableException('Email verification is not configured'); }
    const email = dto.email.trim().toLowerCase();
    await consumeSecurityBudget(this.prisma.client, 'registration', email, 5, 3600);
    const id = randomUUID(), code = String(randomInt(0, 1000000)).padStart(6, '0');
    const passwordHash = await hashPassword(dto.password), emailHash = securityHash('registration-email', email);
    const result = await this.prisma.client.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${emailHash},0))`;
      const exists = await tx.user.findUnique({ where: { email }, select: { id: true } });
      // Even an existing address receives an opaque challenge receipt with the
      // same shape/status; no local identity/password/grant is overwritten.
      await tx.registrationChallenge.create({ data: { id, email, emailHash, passwordHash, fullName: dto.fullName,
        accountType: dto.accountType ?? 'CUSTOMER', codeHash: securityHash('registration-code', id + ':' + code),
        expiresAt: new Date(Date.now() + 600000), ...(exists ? { consumedAt: new Date() } : {}) } });
      return { exists: Boolean(exists) };
    });
    const job = this.mail.sendRegistrationCode(email, code, result.exists).catch(async () => {
      this.logger.error('Registration email delivery failed');
      try { await this.prisma.client.registrationChallenge.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: new Date() } }); }
      catch { this.logger.error('Could not invalidate undelivered registration challenge'); }
    });
    this.pending.add(job); void job.finally(() => this.pending.delete(job));
    return { accepted: true, requestId: id, expiresIn: 600, resendAfter: 60 };
  }

  async verify(id: string, code: string) {
    await consumeSecurityBudget(this.prisma.client, 'registration-verify', id, 5, 600);
    const ref = await this.prisma.client.registrationChallenge.findUnique({ where: { id }, select: { emailHash: true } });
    if (!ref) throw new BadRequestException('Invalid or expired verification code');
    const valid = await this.prisma.client.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${ref.emailHash},0))`;
      await tx.$queryRaw`SELECT id FROM registration_challenges WHERE id=${id}::uuid FOR UPDATE`;
      const challenge = await tx.registrationChallenge.findUnique({ where: { id } }), now = new Date();
      if (!challenge || challenge.consumedAt || challenge.expiresAt <= now || challenge.attempts >= 5) return false;
      const match = timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), Buffer.from(securityHash('registration-code', id + ':' + code), 'hex'));
      await tx.registrationChallenge.update({ where: { id }, data: { attempts: { increment: 1 }, ...(!match && challenge.attempts === 4 ? { consumedAt: now } : {}) } });
      if (!match) return false; // Commit failed-attempt count.
      // Share Google's email-creation fence so a parallel OAuth registration
      // cannot race this check/create pair into an unhandled unique violation.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'google-email:' + challenge.email},0))`;
      if (await tx.user.findUnique({ where: { email: challenge.email }, select: { id: true } })) {
        await tx.registrationChallenge.update({ where: { id }, data: { consumedAt: now } }); return false;
      }
      const user = await tx.user.create({ data: { email: challenge.email, fullName: challenge.fullName, passwordHash: challenge.passwordHash, isEmailVerified: true } });
      if (challenge.accountType === 'BUSINESS_OWNER') await tx.businessOwnerProfile.create({ data: { userId: user.id } });
      else {
        await tx.role.createMany({ data: [{ code: 'CUSTOMER', name: 'Customer' }], skipDuplicates: true });
        const role = await tx.role.findUniqueOrThrow({ where: { code: 'CUSTOMER' } });
        await tx.customerProfile.create({ data: { userId: user.id } });
        await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      }
      await tx.registrationChallenge.updateMany({ where: { emailHash: ref.emailHash, consumedAt: null }, data: { consumedAt: now } });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'AUTH_EMAIL_VERIFIED', entityType: 'User', entityId: user.id } });
      return true;
    }, { timeout: 10000 });
    if (!valid) throw new BadRequestException('Invalid or expired verification code');
    return { success: true };
  }
  async onModuleDestroy() { await Promise.all(this.pending); }
}
