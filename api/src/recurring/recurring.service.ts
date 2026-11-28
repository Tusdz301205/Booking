import {walletMode,walletTerms} from '../payments/wallet-core.js';
import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { setTimeout } from 'node:timers/promises';
import { Actor } from '../common/tenant-scope.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { loadBookingSelection } from '../bookings/booking-selection.js';
import { priceStandaloneUnits } from '../bookings/booking-pricing.js';
import { applyBookingPromotions } from '../promotions/booking-promotion-prices.js';
import { allocateSlotStaff } from '../bookings/available-slots.service.js';
import { addBookingMinutes, assertBookingPolicy, assertBranchWindow, localBookingDay } from '../bookings/bookings.validation.js';
import { readCustomerBookingPolicy } from '../bookings/customer-booking-policy.js';
import { expandRecurrence, Frequency } from './recurrence-schedule.js';
import { lockCustomer } from '../customers/customer-access.js';
import { writeBookingAggregate } from '../bookings/booking-aggregate.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { recurringCommandIdentity, readRecurringCommand, recurringSelections } from './recurring-command.js';
import { bookingQuote, requireBookingQuote } from '../bookings/booking-quote.js';
export interface RecurringPreviewInput { branchId: string; selections: unknown[]; staffMode: 'SAME_STAFF' | 'ANY_AVAILABLE'; staffId?: string; frequency: Frequency; startDate: string; preferredTime: string; occurrenceCount: number; endDate?: string; promotionCode?: string }
@Injectable()
export class RecurringService {
  constructor(private readonly prisma: PrismaService) {}
  async create(actor: Actor, key: unknown, raw: unknown) {
    const identity = recurringCommandIdentity(actor.userId, key, raw);
    let replayOnly = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const customerId = await lockCustomer(tx, actor), replay = await readRecurringCommand(tx, actor, identity);
          if (replay) return replay;
          if (replayOnly) throw new ConflictException('Recurring command could not be resolved');
          const { input, calendar } = identity, ref = await tx.branch.findUnique({ where: { id: input.branchId }, select: { businessId: true } });
          if (!ref) throw new NotFoundException('Branch is unavailable');
          await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.businessId}::uuid`;
          await tx.$queryRaw`SELECT id FROM branches WHERE id=${input.branchId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${input.branchId}::uuid`;
          const branch = await tx.branch.findFirst({ where: { id: input.branchId, deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] }, include: { business: { include: { owner: { select: { userId: true } } } } } });
          if (!branch) throw new NotFoundException('Branch is unavailable');
          const recipe = await loadBookingSelection(tx, branch.id, input.selections), basePrices = priceStandaloneUnits(recipe.units), policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
          const allocations: Awaited<ReturnType<typeof allocateSlotStaff>> = [];
          for (const startAt of calendar.starts) {
            assertBookingPolicy(startAt, new Date(), policy);
            const allocation = (await allocateSlotStaff(tx, branch.id, localBookingDay(startAt), [startAt], recipe.units, policy.defaultBufferMinutes, new Date()))[0];
            if (!allocation) throw new ConflictException('A recurring occurrence is unavailable');
            allocations.push(allocation);
          }
          const staffIds = [...new Set(allocations.flatMap(a => a.assignments.map(i => i.staffId)))].sort();
          await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(staffIds.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`);
          await lockCustomer(tx, actor);
          const now = new Date(), customerPolicy = await readCustomerBookingPolicy(tx, customerId, branch.businessId, now);
          if (!customerPolicy.selfBookingAllowed) throw new ForbiddenException('Booking is temporarily restricted for this salon');
          if (customerPolicy.acknowledgmentRequired && input.violationAcknowledged !== true) throw new ConflictException('Acknowledge the current booking warning before continuing');
          const active = { customerId, branch: { businessId: branch.businessId }, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] as ('PENDING' | 'CONFIRMED' | 'CHECKED_IN')[] } };
          if (await tx.booking.count({ where: { ...active, startAt: { gt: now } } }) + calendar.starts.length > policy.maxFutureBookings) throw new ConflictException('Future booking limit reached for this salon');
          if (policy.confirmationMode === 'MANUAL' && await tx.booking.count({ where: { customerId, branch: { businessId: branch.businessId }, status: 'PENDING' } }) + calendar.starts.length > policy.maxPendingBookings) throw new ConflictException('Pending booking limit reached for this salon');
          for (const [ordinal, startAt] of calendar.starts.entries()) {
            const endAt = addBookingMinutes(startAt, recipe.durationMinutes), day = localBookingDay(startAt), date = new Date(day + 'T00:00:00Z');
            assertBookingPolicy(startAt, now, policy);
            const weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: date.getUTCDay() } } }), holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
            assertBranchWindow(startAt, endAt, weekly, holiday, branch.timezone);
            const pinned = recipe.units.map((u, index) => ({ ...u, requestedStaffId: allocations[ordinal].assignments[index].staffId }));
            if (!(await allocateSlotStaff(tx, branch.id, day, [startAt], pinned, policy.defaultBufferMinutes, now)).length) throw new ConflictException('A recurring occurrence is unavailable');
            if (await tx.booking.findFirst({ where: { customerId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { id: true } })) throw new ConflictException('Customer already has an appointment at a recurring time');
          }
          const prices = await applyBookingPromotions(tx, branch, recipe.units, basePrices, now, input.promotionCode);
          requireBookingQuote(input.bookingQuote, branch.id, prices, recipe.durationMinutes, policy);
          const plan = await tx.recurringBookingPlan.create({ data: { customerId, branchId: branch.id, commandActorId: actor.userId, keyHash: identity.keyHash, requestFingerprint: identity.requestFingerprint,
            frequency: identity.frequency, staffMode: identity.staffMode, staffId: identity.staffId, anchorDate: calendar.anchorDate, preferredMinute: calendar.preferredMinute, occurrenceCount: calendar.starts.length } });
          if (customerPolicy.acknowledgmentRequired) await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_WARNING_ACKNOWLEDGED', entityType: 'RecurringBookingPlan', entityId: plan.id,
            metadata: { customerId, score: customerPolicy.score, windowDays: customerPolicy.windowDays, acknowledged: true, observedAt: now.toISOString() } } });
          for (const [ordinal, startAt] of calendar.starts.entries()) await writeBookingAggregate(tx, { actorId: actor.userId, customerId, branch: { id: branch.id, businessId: branch.businessId, ownerUserId: branch.business.owner.userId },
            identity: { recurringPlanId: plan.id, occurrenceOrdinal: ordinal }, startAt, endAt: addBookingMinutes(startAt, recipe.durationMinutes), now, acceptedDepositQuote: input.depositQuote, note: input.note, contact: input.contact, prices, assignments: allocations[ordinal].assignments, policy });
          await tx.recurringBookingPlan.update({ where: { id: plan.id }, data: { status: 'ACTIVE' } });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'RECURRING_PLAN_CREATE', entityType: 'RecurringBookingPlan', entityId: plan.id,
            metadata: { frequency: identity.frequency, staffMode: identity.staffMode, occurrenceCount: calendar.starts.length, policy: 'ALL_OR_NOTHING' } } });
          const receipt = await readRecurringCommand(tx, actor, identity);
          if (!receipt) throw new ConflictException('Recurring receipt could not be resolved');
          return receipt;
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        const kind = classifyBookingDatabaseFailure(error, 'RecurringBookingPlan');
        if (kind === 'CAPACITY_CONFLICT') throw new ConflictException('A recurring occurrence is unavailable');
        if (kind !== 'RETRY_TRANSACTION' && kind !== 'COMMAND_EXISTS') throw error;
        if (kind === 'COMMAND_EXISTS') replayOnly = true;
        if (attempt === 3) throw new ConflictException('Recurring plan changed concurrently; retry the same command');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Recurring plan could not be created');
  }
  async preview(actor: Actor, input: RecurringPreviewInput) {
    const calendar = expandRecurrence(input.startDate, input.preferredTime, input.frequency, input.occurrenceCount, input.endDate), selections = recurringSelections(input);
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const now = new Date();
      if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
      if (!actor.customerId || !await tx.customerProfile.findFirst({ where: { id: actor.customerId, userId: actor.userId, deletedAt: null }, select: { id: true } }) || !await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'CUSTOMER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Customer access required');
      const branch = await tx.branch.findFirst({ where: { id: input.branchId, deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] }, select: { id: true, businessId: true, timezone: true } });
      if (!branch) throw new NotFoundException('Branch is unavailable');
      const recipe = await loadBookingSelection(tx, branch.id, selections), prices = await applyBookingPromotions(tx, branch, recipe.units, priceStandaloneUnits(recipe.units), now, input.promotionCode), policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) }, customerPolicy = await readCustomerBookingPolicy(tx, actor.customerId, branch.businessId, now);
      const active = { customerId: actor.customerId, branch: { businessId: branch.businessId }, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] as ('PENDING' | 'CONFIRMED' | 'CHECKED_IN')[] } };
      const future = await tx.booking.count({ where: { ...active, startAt: { gt: now } } }), pending = await tx.booking.count({ where: { customerId: actor.customerId, branch: { businessId: branch.businessId }, status: 'PENDING' } });
      const blockingReasons: string[] = [];
      if (!customerPolicy.selfBookingAllowed) blockingReasons.push('CUSTOMER_RESTRICTED');
      if (customerPolicy.acknowledgmentRequired) blockingReasons.push('WARNING_ACKNOWLEDGMENT_REQUIRED');
      if (future + calendar.starts.length > policy.maxFutureBookings) blockingReasons.push('FUTURE_BOOKING_LIMIT');
      if (policy.confirmationMode === 'MANUAL' && pending + calendar.starts.length > policy.maxPendingBookings) blockingReasons.push('PENDING_BOOKING_LIMIT');
      const occurrences = [];
      for (const [ordinal, startAt] of calendar.starts.entries()) {
        const endAt = addBookingMinutes(startAt, recipe.durationMinutes), day = localBookingDay(startAt), date = new Date(day + 'T00:00:00Z');
        let reasonCode: string | null = null;
        try { assertBookingPolicy(startAt, now, policy); } catch (error) { if (!(error instanceof ConflictException)) throw error; reasonCode = 'TIME_POLICY'; }
        if (!reasonCode) {
          const weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: date.getUTCDay() } } }), holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
          try { assertBranchWindow(startAt, endAt, weekly, holiday, branch.timezone); } catch (error) { if (!(error instanceof ConflictException)) throw error; reasonCode = 'BRANCH_WINDOW'; }
        }
        const allocation = !reasonCode ? (await allocateSlotStaff(tx, branch.id, day, [startAt], recipe.units, policy.defaultBufferMinutes, now))[0] : undefined;
        if (!reasonCode && !allocation) reasonCode = 'STAFF_UNAVAILABLE';
        if (!reasonCode && await tx.booking.findFirst({ where: { customerId: actor.customerId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { id: true } })) reasonCode = 'CUSTOMER_OVERLAP';
        occurrences.push({ bookingQuote: bookingQuote(branch.id, prices, recipe.durationMinutes, policy), ...(walletMode()?{walletDeposit:walletTerms(branch.id,prices.totalEstimatedAmount,policy.cancellationHours)}:{}), ordinal, startAt, endAt, available: !reasonCode, reasonCode, ...prices, assignments: reasonCode ? [] : allocation!.assignments.map(a => ({ ...a, start: new Date(a.start).toISOString(), end: new Date(a.end).toISOString() })) });
      }
      return { bookingQuote: bookingQuote(branch.id, prices, recipe.durationMinutes, policy), branchId: branch.id, timezone: branch.timezone, frequency: input.frequency, staffMode: input.staffMode, occurrenceCount: calendar.starts.length, serverNow: now,
        bookingLimits: { bookingHorizonDays: policy.bookingHorizonDays, leadTimeMinutes: policy.leadTimeMinutes, maxFutureBookings: policy.maxFutureBookings, maxPendingBookings: policy.maxPendingBookings, confirmationMode: policy.confirmationMode, futureBookingCount: future, pendingBookingCount: pending },
        customerPolicy, blockingReasons, canCreate: !blockingReasons.length && occurrences.every(o => o.available), occurrences,
        policy: 'ALL_OR_NOTHING', reservation: false };
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
  }
}
