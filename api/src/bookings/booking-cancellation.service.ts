import { depositTransition } from '../payments/deposit-core.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { assertCustomerCutoff } from './bookings.validation.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { expireChangeRequests } from './change-request-expiry.js';
import { purchasedCancellationHours } from './purchased-policy.js';
@Injectable()
export class BookingCancellationService {
  constructor(private readonly prisma: PrismaService) {}
  async cancel(actor: Actor, id: string, expectedVersion: number, rawReason?: string) {
    const reason = rawReason?.normalize('NFC').trim();
    if (!reason) throw new BadRequestException('Cancellation reason is required');
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const ref = await tx.booking.findUnique({ where: { id }, select: { customerId: true, branchId: true, customer: { select: { userId: true } }, branch: { select: { businessId: true } } } });
          if (!ref) throw new NotFoundException('Booking not found');
          const self = actor.customerId === ref.customerId;
          if (actor.customerId && !self) throw new ForbiddenException('Booking access denied');
          await tx.$queryRaw`SELECT id FROM users WHERE id IN (${actor.userId}::uuid,${ref.customer.userId}::uuid) ORDER BY id FOR NO KEY UPDATE`;
          await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE`;
          if (self) await lockCustomer(tx, actor);
          else await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${ref.customerId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.branch.businessId}::uuid`;
          await tx.$queryRaw`SELECT id FROM branches WHERE id=${ref.branchId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${ref.branchId}::uuid`;
          const staff = await tx.bookingService.findMany({ where: { bookingId: id }, select: { staffId: true }, distinct: ['staffId'], orderBy: { staffId: 'asc' } });
          if (staff.length) await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(staff.map(s => Prisma.sql`${s.staffId}::uuid`))}) ORDER BY id FOR UPDATE`);
          await tx.$queryRaw`SELECT id FROM bookings WHERE id=${id}::uuid FOR UPDATE`;
          const branch = await tx.branch.findUnique({ where: { id: ref.branchId }, include: { business: { include: { owner: { select: { userId: true, deletedAt: true } } } } } });
          if (!branch) throw new NotFoundException('Booking tenant not found');
          if (self) await lockCustomer(tx, actor);
          else await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=${actor.userId}::uuid
            AND g.business_id=${branch.businessId}::uuid AND g.branch_id IS NULL AND r.code='BUSINESS_OWNER' ORDER BY g.id FOR SHARE OF g`;
          const now = new Date();
          if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
          if (!self && (branch.deletedAt || branch.business.deletedAt || branch.business.owner.deletedAt || branch.business.owner.userId !== actor.userId || !await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } }))) throw new ForbiddenException('Owner cancellation access required');
          const booking = await tx.booking.findUnique({ where: { id } });
          if (!booking) throw new NotFoundException('Booking not found');
          if (booking.version !== expectedVersion) throw new ConflictException('Booking changed; reload before cancelling');
          if (!(self ? ['PENDING', 'CONFIRMED'] : ['PENDING', 'CONFIRMED', 'CHECKED_IN']).includes(booking.status)) throw new ConflictException('Booking cannot be cancelled');
          if (self) {
            if (booking.status === 'PENDING' && (!booking.pendingExpiresAt || +booking.pendingExpiresAt <= +now)) throw new ConflictException('Pending hold has expired');
            const policy = await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } });
            assertCustomerCutoff(booking.startAt, now, await purchasedCancellationHours(tx, id, policy?.cancellationHours ?? DEFAULT_POLICY.cancellationHours));
          }
          await depositTransition(tx, id, 'CANCELLED', {customerCancelled:self, now, actorId:actor.userId});
          const result = await tx.booking.update({ where: { id }, data: { status: 'CANCELLED', pendingExpiresAt: null, version: { increment: 1 } }, select: { id: true, status: true, version: true } });
          const requests = await expireChangeRequests(tx, { bookingId: id, dueOnly: false, now, actorId: actor.userId });
          await tx.bookingStatusHistory.create({ data: { bookingId: id, actorId: actor.userId, fromStatus: booking.status, toStatus: 'CANCELLED', reason, occurredAt: now } });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_CANCELLED', entityType: 'Booking', entityId: id, metadata: { fromStatus: booking.status, version: result.version, cancelledBy: self ? 'CUSTOMER' : 'OWNER', expiredChangeRequests: requests.count } } });
          const recipients = new Set<string>();
          if (self) {
            const grants = await tx.userRole.findMany({ where: { businessId: branch.businessId, user: { isActive: true, deletedAt: null }, AND: [
              { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, { OR: [{ role: { code: 'BUSINESS_OWNER' }, branchId: null, userId: branch.business.owner.userId }, { role: { code: 'RECEPTIONIST' }, branchId: branch.id }] } ] }, select: { userId: true }, distinct: ['userId'] });
            for (const grant of grants) recipients.add(grant.userId);
          } else recipients.add(ref.customer.userId);
          for (const userId of recipients) await tx.notificationOutbox.create({ data: { eventType: 'BOOKING_CANCELLED', aggregateId: id, bookingId: id, userId,
            dedupeKey: `BOOKING_CANCELLED:${id}:${result.version}:${userId}`, payload: { bookingId: id, branchId: branch.id, status: 'CANCELLED' } } });
          return result;
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Booking changed concurrently; reload before cancelling');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Booking could not be cancelled');
  }
}
