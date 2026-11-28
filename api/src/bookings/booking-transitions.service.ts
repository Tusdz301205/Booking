import { depositTransition } from '../payments/deposit-core.js';
import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { assertSalonTransition, SalonTransition } from './booking-state.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { expireChangeRequests } from './change-request-expiry.js';
import { recordNoShowViolation } from './customer-booking-policy.js';
@Injectable()
export class BookingTransitionsService {
  constructor(private readonly prisma: PrismaService) {}
  async transition(actor: Actor, id: string, target: SalonTransition | 'NO_SHOW', expectedVersion: number, rawReason?: string) {
    const reason = rawReason?.normalize('NFC').trim() || null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const ref = await tx.booking.findUnique({ where: { id }, select: { customerId: true, branchId: true, customer: { select: { userId: true } }, branch: { select: { businessId: true } } } });
          if (!ref) throw new NotFoundException('Booking not found');
          // Non-key user locks permit FK audit/outbox acquisition while actor
          // and Customer locks are held in stable UUID order across salon work.
          await tx.$queryRaw`SELECT id FROM users WHERE id IN (${actor.userId}::uuid,${ref.customer.userId}::uuid) ORDER BY id FOR NO KEY UPDATE`;
          await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${ref.customerId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.branch.businessId}::uuid`;
          await tx.$queryRaw`SELECT id FROM branches WHERE id=${ref.branchId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${ref.branchId}::uuid`;
          const items = await tx.bookingService.findMany({ where: { bookingId: id }, select: { staffId: true }, distinct: ['staffId'], orderBy: { staffId: 'asc' } });
          if (items.length) await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(items.map(i => Prisma.sql`${i.staffId}::uuid`))}) ORDER BY id FOR UPDATE`);
          await tx.$queryRaw`SELECT id FROM bookings WHERE id=${id}::uuid FOR UPDATE`;
          const now = new Date();
          const branch = await tx.branch.findFirst({ where: { id: ref.branchId, deletedAt: null, business: { deletedAt: null } }, include: { business: { include: { owner: { select: { userId: true, deletedAt: true } } } } } });
          if (!branch) throw new NotFoundException('Booking tenant is unavailable');
          // A snapshot read alone can retain a grant deleted after BEGIN.
          // Locking the matching row forces a stale Serializable reader to
          // retry, then authorize against the current committed grants.
          await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id
            WHERE g.user_id=${actor.userId}::uuid AND g.business_id=${branch.businessId}::uuid
            AND (g.expires_at IS NULL OR g.expires_at>${now})
            AND ((r.code='BUSINESS_OWNER' AND g.branch_id IS NULL)
              OR (r.code='RECEPTIONIST' AND g.branch_id=${branch.id}::uuid AND ${target}::text<>'COMPLETED'))
            ORDER BY g.id FOR SHARE OF g`;
          const decisionNow = new Date();
          if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: decisionNow }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
          const owner = branch.business.owner.userId === actor.userId && !branch.business.owner.deletedAt && await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: decisionNow } }] }, select: { id: true } });
          const receptionist = target !== 'COMPLETED' && await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: branch.id, role: { code: 'RECEPTIONIST' }, OR: [{ expiresAt: null }, { expiresAt: { gt: decisionNow } }] }, select: { id: true } });
          if (!owner && !receptionist) throw new ForbiddenException('Salon action access required');
          const booking = await tx.booking.findUnique({ where: { id } });
          if (!booking) throw new NotFoundException('Booking not found');
          const policy = await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } });
          if (target === 'NO_SHOW') {
            if (booking.version !== expectedVersion) throw new ConflictException({code:'BOOKING_VERSION_CHANGED'});
            if (booking.status !== 'CONFIRMED') throw new ConflictException({code:'BOOKING_TRANSITION_INVALID'});
            if (+decisionNow < +booking.startAt + (policy?.noShowGraceMinutes ?? DEFAULT_POLICY.noShowGraceMinutes) * 60000) throw new ConflictException({code:'BOOKING_NO_SHOW_TOO_EARLY'});
          } else assertSalonTransition(booking, target, expectedVersion, owner ? 'BUSINESS_OWNER' : 'RECEPTIONIST', decisionNow, policy?.earlyCheckInMinutes ?? DEFAULT_POLICY.earlyCheckInMinutes, reason ?? undefined);
          await depositTransition(tx, id, target, {now:decisionNow,actorId:actor.userId});
          const result = await tx.booking.update({ where: { id }, data: { status: target, pendingExpiresAt: null, version: { increment: 1 } }, select: { id: true, status: true, version: true } });
          if (target === 'NO_SHOW') await recordNoShowViolation(tx, id, actor.userId, decisionNow);
          if (target !== 'CONFIRMED') await expireChangeRequests(tx, { bookingId: id, dueOnly: false, now: decisionNow, actorId: actor.userId });
          await tx.bookingStatusHistory.create({ data: { bookingId: id, actorId: actor.userId, fromStatus: booking.status, toStatus: target, reason, occurredAt: decisionNow } });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_' + target, entityType: 'Booking', entityId: id, metadata: { fromStatus: booking.status, toStatus: target, version: result.version } } });
          await tx.notificationOutbox.create({ data: { eventType: 'BOOKING_' + target, aggregateId: id, bookingId: id, userId: ref.customer.userId,
            dedupeKey: `BOOKING_${target}:${id}:${result.version}:${ref.customer.userId}`, payload: { bookingId: id, branchId: branch.id, status: target } } });
          return result;
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        const kind = classifyBookingDatabaseFailure(error);
        if (kind === 'CAPACITY_CONFLICT') throw new ConflictException('Booking capacity changed');
        if (kind !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Booking changed concurrently; reload before acting');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Booking transition could not be completed');
  }
}
