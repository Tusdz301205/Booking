import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { bookingCommandIdentity, bookingReceipt, readBookingCommand } from './booking-command.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { loadBookingSelection } from './booking-selection.js';
import { priceStandaloneUnits } from './booking-pricing.js';
import { applyBookingPromotions } from '../promotions/booking-promotion-prices.js';
import { allocateSlotStaff } from './available-slots.service.js';
import { addBookingMinutes, assertBookingPolicy, assertBranchWindow, localBookingDay } from './bookings.validation.js';
import { writeBookingAggregate } from './booking-aggregate.js';
import { readCustomerBookingPolicy } from './customer-booking-policy.js';
import { checkWaitlistOffer, finishWaitlistOffer } from '../waitlist/waitlist-core.js';
import { requireBookingQuote } from './booking-quote.js';
import { requireOpenBookingCommand } from './booking-command-resolution.js';
@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}
  async create(actor: Actor, key: unknown, raw: unknown, waitlist?: { offerId: string }) {
    const identity = bookingCommandIdentity(actor.userId, key, raw);
    let replayOnly = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const customerId = await lockCustomer(tx, actor), replay = await readBookingCommand(tx, actor, identity);
          if (replay) {
            if (waitlist) await checkWaitlistOffer(tx, actor, identity.input, waitlist.offerId, replay.id);
            return replay;
          }
          if (replayOnly) throw new ConflictException('Booking command could not be resolved');
          await requireOpenBookingCommand(tx, identity);
          const { input } = identity, ref = await tx.branch.findUnique({ where: { id: input.branchId }, select: { businessId: true } });
          if (!ref) throw new NotFoundException('Branch is unavailable');
          // Child catalog/calendar writers participate in these MVCC fences.
          // No key changes: Business lock remains compatible with audit FKs.
          await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.businessId}::uuid`;
          await tx.$queryRaw`SELECT id FROM branches WHERE id=${input.branchId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${input.branchId}::uuid`;
          if (waitlist) await checkWaitlistOffer(tx, actor, input, waitlist.offerId);
          const branch = await tx.branch.findFirst({ where: { id: input.branchId, businessId: ref.businessId, deletedAt: null, status: 'APPROVED',
            business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] }, include: { business: { include: { owner: { select: { userId: true } } } } } });
          if (!branch) throw new NotFoundException('Branch is unavailable');
          const recipe = await loadBookingSelection(tx, branch.id, input.selections), basePrices = priceStandaloneUnits(recipe.units);
          const startAt = new Date(input.startAt), endAt = addBookingMinutes(startAt, recipe.durationMinutes), day = localBookingDay(startAt), date = new Date(day + 'T00:00:00Z'), weekday = date.getUTCDay();
          const policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
          const weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: weekday } } });
          const holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
          assertBranchWindow(startAt, endAt, weekly, holiday, branch.timezone);
          const proposed = (await allocateSlotStaff(tx, branch.id, day, [startAt], recipe.units, policy.defaultBufferMinutes, new Date()))[0];
          if (!proposed) throw new ConflictException('Selected appointment is unavailable');
          const staffIds = [...new Set(proposed.assignments.map(a => a.staffId))].sort();
          await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(staffIds.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`);
          // A wait can cross lead time, session/grant expiry or an overdue visit.
          await lockCustomer(tx, actor);
          const now = new Date();
          assertBookingPolicy(startAt, now, policy);
          const pinned = recipe.units.map((u, index) => ({ ...u, requestedStaffId: proposed.assignments[index].staffId }));
          if (!(await allocateSlotStaff(tx, branch.id, day, [startAt], pinned, policy.defaultBufferMinutes, now)).length) throw new ConflictException('Selected appointment is unavailable');
          const customerPolicy = await readCustomerBookingPolicy(tx, customerId, branch.businessId, now);
          if (!customerPolicy.selfBookingAllowed) throw new ForbiddenException('Booking is temporarily restricted for this salon');
          if (customerPolicy.acknowledgmentRequired && input.violationAcknowledged !== true) throw new ConflictException('Acknowledge the current booking warning before continuing');
          const active = { customerId, branch: { businessId: branch.businessId }, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] as ('PENDING'|'CONFIRMED'|'CHECKED_IN')[] } };
          const futureCount = await tx.booking.count({ where: { ...active, startAt: { gt: now } } });
          if (futureCount >= policy.maxFutureBookings) throw new ConflictException('Future booking limit reached for this salon');
          if (policy.confirmationMode === 'MANUAL' && await tx.booking.count({ where: { customerId, branch: { businessId: branch.businessId }, status: 'PENDING' } }) >= policy.maxPendingBookings) throw new ConflictException('Pending booking limit reached for this salon');
          if (await tx.booking.findFirst({ where: { customerId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { id: true } })) throw new ConflictException('Customer already has an appointment at this time');
          const prices = await applyBookingPromotions(tx, branch, recipe.units, basePrices, now, input.promotionCode);
          requireBookingQuote(input.bookingQuote, branch.id, prices, recipe.durationMinutes, policy);
          if (waitlist) await checkWaitlistOffer(tx, actor, input, waitlist.offerId, undefined, endAt);
          const booking = await writeBookingAggregate(tx, { actorId: actor.userId, customerId, branch: { id: branch.id, businessId: branch.businessId, ownerUserId: branch.business.owner.userId },
            identity: { commandActorId: actor.userId, keyHash: identity.keyHash, requestFingerprint: identity.requestFingerprint },
            acceptedDepositQuote: input.depositQuote, startAt, endAt, now, note: input.note, contact: input.contact, prices, assignments: proposed.assignments, policy,
            ...(customerPolicy.acknowledgmentRequired ? { warning: { score: customerPolicy.score, windowDays: customerPolicy.windowDays } } : {}) });
          if (waitlist) await finishWaitlistOffer(tx, waitlist.offerId, booking.id);
          return bookingReceipt(booking);
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        const kind = classifyBookingDatabaseFailure(error);
        if (kind === 'CAPACITY_CONFLICT') throw new ConflictException('Selected appointment is unavailable');
        if (kind !== 'RETRY_TRANSACTION' && kind !== 'COMMAND_EXISTS') throw error;
        if (kind === 'COMMAND_EXISTS') replayOnly = true;
        if (attempt === 3) throw new ConflictException('Booking changed concurrently; retry the same command');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Booking could not be created');
  }
}
