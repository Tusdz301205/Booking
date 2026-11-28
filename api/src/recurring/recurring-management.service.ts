import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { BookingCancellationService } from '../bookings/booking-cancellation.service.js';
export type PlanStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED';
export interface RecurringListQuery { page: number; limit: number; status?: PlanStatus }
const select = { id: true, status: true, frequency: true, staffMode: true, staffId: true, anchorDate: true, preferredMinute: true, timezone: true, occurrenceCount: true, resultVersion: true, createdAt: true, updatedAt: true,
  branch: { select: { id: true, name: true, business: { select: { id: true, name: true } } } },
  booking_recurringPlan: { take: 12, orderBy: { occurrenceOrdinal: 'asc' as const }, select: { id: true, bookingCode: true, occurrenceOrdinal: true, status: true, startAt: true, endAt: true, version: true } } } satisfies Prisma.RecurringBookingPlanSelect;
const project = (plan: Prisma.RecurringBookingPlanGetPayload<{ select: typeof select }>) => {
  const { booking_recurringPlan, ...safe } = plan;
  return { ...safe, occurrences: booking_recurringPlan.map(({ id, occurrenceOrdinal, ...booking }) => ({ ...booking, ordinal: occurrenceOrdinal, bookingId: id })) };
};
@Injectable()
export class RecurringManagementService {
  constructor(private readonly prisma: PrismaService, private readonly cancellation: BookingCancellationService) {}
  private async read<T>(actor: Actor, work: (tx: Prisma.TransactionClient, customerId: string) => Promise<T>) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const now = new Date();
      if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
      if (!actor.customerId || !await tx.customerProfile.findFirst({ where: { id: actor.customerId, userId: actor.userId, deletedAt: null }, select: { id: true } }) || !await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'CUSTOMER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Customer access required');
      return work(tx, actor.customerId);
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
  }
  mine(actor: Actor, query: RecurringListQuery) {
    return this.read(actor, async (tx, customerId) => {
      const where = { customerId, ...(query.status ? { status: query.status } : {}) };
      const total = await tx.recurringBookingPlan.count({ where }), plans = await tx.recurringBookingPlan.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items: plans.map(project), total, page: query.page, limit: query.limit };
    });
  }
  get(actor: Actor, id: string) {
    return this.read(actor, async (tx, customerId) => {
      const plan = await tx.recurringBookingPlan.findFirst({ where: { id, customerId }, select });
      if (!plan) throw new NotFoundException('Recurring plan not found');
      return project(plan);
    });
  }
  async changeStatus(actor: Actor, id: string, target: PlanStatus, expectedStatus?: PlanStatus) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const customerId = await lockCustomer(tx, actor);
          await tx.$queryRaw`SELECT id FROM recurring_booking_plans WHERE id=${id}::uuid AND customer_id=${customerId}::uuid FOR UPDATE`;
          // Recheck live expiry after the plan wait, without acquiring new scope.
          await lockCustomer(tx, actor);
          const plan = await tx.recurringBookingPlan.findFirst({ where: { id, customerId }, select: { id: true, status: true, occurrenceCount: true, branchId: true, branch: { select: { businessId: true } } } });
          if (!plan) throw new NotFoundException('Recurring plan not found');
          if (expectedStatus && expectedStatus !== plan.status) throw new ConflictException('Recurring plan changed; reload before acting');
          if (plan.status !== target) {
            if (plan.status === 'CANCELLED' || plan.status === 'CREATING' || !['ACTIVE', 'PAUSED', 'CANCELLED'].includes(target)) throw new ConflictException('Invalid recurring plan transition');
            await tx.recurringBookingPlan.update({ where: { id: plan.id }, data: { status: target } });
            await tx.auditLog.create({ data: { actorId: actor.userId, businessId: plan.branch.businessId, branchId: plan.branchId, action: 'RECURRING_PLAN_STATUS', entityType: 'RecurringBookingPlan', entityId: plan.id,
              metadata: { fromStatus: plan.status, toStatus: target, occurrenceCount: plan.occurrenceCount, generatedBookingsUnchanged: true } } });
          }
          return { id: plan.id, status: target, occurrenceCount: plan.occurrenceCount, generatedBookingsUnchanged: true, uncreatedOccurrences: 0 };
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        if (classifyBookingDatabaseFailure(error, 'RecurringBookingPlan') !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Recurring plan changed concurrently; reload before acting');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Recurring plan could not be changed');
  }
  async cancelOccurrence(actor: Actor, planId: string, bookingId: string, expectedVersion: number, reason?: string) {
    await this.read(actor, async (tx, customerId) => {
      if (!await tx.recurringBookingPlan.findFirst({ where: { id: planId, customerId, booking_recurringPlan: { some: { id: bookingId } } }, select: { id: true } })) throw new NotFoundException('Recurring occurrence not found');
    });
    // Membership is immutable in frozen SQL. The independent booking command
    // revalidates live Customer authorization, version, cutoff and all effects.
    return this.cancellation.cancel(actor, bookingId, expectedVersion, reason);
  }
}
