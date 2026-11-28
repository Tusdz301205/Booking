import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { lockAccountAuthority, mutationTransaction, requireAccountAuthority, requireMutationAuthority } from '../common/mutation-authority.js';
import { requireMediaSession } from '../media/media-access.js';

const REQUEST = 'ACCOUNT_DELETION_REQUESTED', CANCEL = 'ACCOUNT_DELETION_CANCELLED';
const selection = { id: true, occurredAt: true } as const;
@Injectable()
export class AccountDeletionService {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}
  private async latest(tx: Prisma.TransactionClient, userId: string) {
    const request = await tx.auditLog.findFirst({ where: { actorId: userId, action: REQUEST }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], select: selection });
    if (!request) return null;
    const cancelled = await tx.auditLog.findFirst({ where: { actorId: userId, action: CANCEL, entityId: request.id }, select: { id: true } });
    return { id: request.id, createdAt: request.occurredAt, status: cancelled ? 'CANCELLED' : 'PENDING_REVIEW' };
  }
  status(actor: Actor) {
    return this.prisma.client.$transaction(async tx => {
      await requireMediaSession(tx, actor);
      return { request: await this.latest(tx, actor.userId) };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async request(actor: Actor, password: string) {
    const user = await this.prisma.client.user.findUnique({ where: { id: actor.userId }, select: { passwordHash: true } });
    if (!await this.auth.verifyPassword(password, user?.passwordHash)) throw new BadRequestException('Password confirmation failed');
    return mutationTransaction(this.prisma.client, async tx => {
      await lockAccountAuthority(tx, actor);
      const current = await tx.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { passwordHash: true } });
      if (current.passwordHash !== user?.passwordHash) throw new UnauthorizedException('Invalid credentials');
      const prior = await this.latest(tx, actor.userId);
      if (prior?.status === 'PENDING_REVIEW') return prior;
      const id = randomUUID();
      const row = await tx.auditLog.create({ data: { id, actorId: actor.userId, action: REQUEST, entityType: 'AccountDeletionRequest', entityId: id, metadata: { policyVersion: 1, processing: 'MANUAL_REVIEW', bankTransferRequested: false } }, select: selection });
      await requireAccountAuthority(tx, actor);
      return { id: row.id, createdAt: row.occurredAt, status: 'PENDING_REVIEW' };
    });
  }
  cancel(actor: Actor) {
    return mutationTransaction(this.prisma.client, async tx => {
      await lockAccountAuthority(tx, actor);
      const prior = await this.latest(tx, actor.userId);
      if (!prior) throw new BadRequestException('No deletion request');
      if (prior.status === 'PENDING_REVIEW') await tx.auditLog.create({ data: { actorId: actor.userId, action: CANCEL, entityType: 'AccountDeletionRequest', entityId: prior.id } });
      await requireAccountAuthority(tx, actor);
      return { ...prior, status: 'CANCELLED' };
    });
  }
  admin(actor: Actor) {
    return this.prisma.client.$transaction(async tx => {
      await requireMutationAuthority(tx, actor, 'PLATFORM_ADMIN', null);
      return tx.$queryRaw<{ id: string; createdAt: Date; userId: string; fullName: string; email: string }[]>`
        SELECT a.id,a.occurred_at AS "createdAt",u.id AS "userId",u.full_name AS "fullName",u.email
        FROM audit_logs a JOIN users u ON u.id=a.actor_id
        WHERE a.action='ACCOUNT_DELETION_REQUESTED'
          AND NOT EXISTS(SELECT 1 FROM audit_logs c WHERE c.action='ACCOUNT_DELETION_CANCELLED' AND c.actor_id=a.actor_id AND c.entity_id=a.id::text)
        ORDER BY a.occurred_at,a.id LIMIT 100`;
    }, { isolationLevel: 'RepeatableRead' });
  }
}
