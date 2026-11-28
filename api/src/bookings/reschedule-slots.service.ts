import {rescheduleTiming,assertHeldRescheduleDeposit} from './late-reschedule.js';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingReaderService } from './booking-reader.service.js';
import { Actor } from '../common/tenant-scope.js';
import { RescheduleSlotsQuery } from './dto/available-slots.dto.js';
import { DEFAULT_POLICY, PolicyValues } from '../branches/branch-policy.service.js';
import { addBookingMinutes, assertCustomerCutoff, branchOpeningWindow, BOOKING_TIMEZONE, localDayMinute } from './bookings.validation.js';
import { BookingUnit, loadBookingSelection } from './booking-selection.js';
import { allocateSlotStaff } from './available-slots.service.js';

@Injectable()
export class RescheduleSlotsService {
  constructor(private readonly reader: BookingReaderService) {}

  list(actor: Actor, id: string, query: RescheduleSlotsQuery) {
    const dayStart = localDayMinute(query.date, 0), date = new Date(query.date + 'T00:00:00Z'), weekday = date.getUTCDay();
    return this.reader.readSnapshot(actor, async (tx, now) => {
      const customerId = await this.reader.requireCustomerScope(tx, actor, now);
      const booking = await tx.booking.findFirst({ where: { id, customerId }, select: {
        id: true, branchId: true, status: true, version: true, startAt: true, pendingExpiresAt: true,
        booking_service_booking: { take: 101, orderBy: [{ selectionOrder: 'asc' }, { unitOrdinal: 'asc' }], select: {
          serviceId: true, variantId: true, staffId: true, selectionOrder: true, unitOrdinal: true, durationSnapshot: true,
          serviceNameSnapshot: true, variantNameSnapshot: true, categorySnapshotId: true, categoryNameSnapshot: true, priceOriginalSnapshot: true,
        } },
      } });
      if (!booking) throw new NotFoundException('Booking not found');
      if (booking.version !== query.expectedBookingVersion || !['PENDING', 'CONFIRMED'].includes(booking.status) || +booking.startAt <= +now)
        throw new ConflictException('Booking changed or already started');
      if (booking.status === 'PENDING' && (!booking.pendingExpiresAt || +booking.pendingExpiresAt <= +now)) throw new ConflictException('Pending booking hold has expired');
      const branch = await tx.branch.findFirst({ where: { id: booking.branchId, deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] }, select: { id: true, timezone: true } });
      if (!branch) throw new NotFoundException('Booking tenant is unavailable');
      const policy: PolicyValues = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
      const timing=rescheduleTiming(booking.startAt,now,policy.rescheduleHours);
      if(timing.lateReschedule)assertHeldRescheduleDeposit(await tx.bookingDeposit.findUnique({where:{bookingId:id}}));
      if (await tx.appointmentChangeRequest.findFirst({ where: { bookingId: id, status: 'PENDING', expiresAt: { gt: now } }, select: { id: true } })) throw new ConflictException('A change request is already pending');
      const items = booking.booking_service_booking;
      if (!items.length || items.length > 100) throw new ConflictException('Unsupported purchased selection');
      // Same eligibility checks as RESCHEDULE creation, without replacing the
      // purchased durations/ordering/Staff assignments with current catalogue.
      await loadBookingSelection(tx, branch.id, items.map(item => ({ serviceId: item.serviceId, ...(item.variantId ? { variantId: item.variantId } : {}), quantity: 1 })));
      const units: BookingUnit[] = items.map(item => ({ selectionOrder: item.selectionOrder, unitOrdinal: item.unitOrdinal, serviceId: item.serviceId, variantId: item.variantId,
        requestedStaffId: item.staffId, durationMinutes: item.durationSnapshot, serviceName: item.serviceNameSnapshot, variantName: item.variantNameSnapshot,
        categoryId: item.categorySnapshotId, categoryName: item.categoryNameSnapshot, basePrice: item.priceOriginalSnapshot }));
      const durationMinutes = units.reduce((sum, item) => sum + item.durationMinutes, 0);
      const empty = { ...timing,bookingId: booking.id, bookingVersion: booking.version, date: query.date, timezone: BOOKING_TIMEZONE, serverNow: now, durationMinutes, slotStepMinutes: 30, slots: [] };
      if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440 || units.some(item => !Number.isSafeInteger(item.durationMinutes) || item.durationMinutes < 1)) throw new ConflictException('Unsupported purchased duration');
      const weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: weekday } } });
      const holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
      let opening; try { opening = branchOpeningWindow(dayStart, weekly, holiday, branch.timezone); } catch (error) { if (error instanceof ConflictException) return empty; throw error; }
      const earliest = addBookingMinutes(now, policy.leadTimeMinutes), latest = addBookingMinutes(now, policy.bookingHorizonDays * 1440), starts: Date[] = [];
      for (let cursor = +opening.startAt; cursor + durationMinutes * 60000 <= +opening.endAt; cursor += 30 * 60000)
        if (cursor > +now && cursor >= +earliest && cursor <= +latest && cursor !== +booking.startAt) starts.push(new Date(cursor));
      // Match the RESCHEDULE command's own-Customer overlap predicate without
      // loading the Customer's calendar or treating this Booking as a conflict.
      const customerFree = starts.length ? await tx.$queryRawUnsafe<{ start: Date }[]>(`
        SELECT candidate AS start FROM unnest($1::timestamptz[]) AS candidate
        WHERE NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id=$2::uuid AND b.id<>$3::uuid
          AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')
          AND b.start_at<candidate+make_interval(mins=>$4::integer) AND b.end_at>candidate)
        ORDER BY candidate`, starts, customerId, booking.id, durationMinutes) : [];
      const rows = await allocateSlotStaff(tx, branch.id, query.date, customerFree.map(row => row.start), units, policy.defaultBufferMinutes, now, booking.id);
      return { ...empty, slots: rows.map(row => {
        const assignments = row.assignments.map(item => ({ ...item, start: new Date(item.start).toISOString(), end: new Date(item.end).toISOString() }));
        const sameStaff = assignments.every(item => item.staffId === assignments[0].staffId);
        return { start: row.start.toISOString(), end: addBookingMinutes(row.start, durationMinutes).toISOString(),
          staffId: sameStaff ? assignments[0].staffId : null, staffName: sameStaff ? assignments[0].staffName : null, assignments };
      }) };
    });
  }
}
