import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { BookingStatus, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { BookingPageQuery, CalendarRangeQuery, MyBookingsQuery, OwnCalendarSummaryQuery, SalonQueueQuery } from './dto/booking-read.dto.js';
import { parseBookingInstant } from './bookings.validation.js';
import { isUUID } from 'class-validator';
import { bookingLocationAddress } from '../branches/branch-location.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { bookingChangeDeadlines } from './booking-change-deadlines.js';
const branchSelect = { id: true, name: true, address: true, timezone: true, status: true, deletedAt: true, district: { select: { province: { select: { code: true } } } }, ward: { select: { province: { select: { code: true } } } }, business: { select: { id: true, name: true, status: true, deletedAt: true } } } as const;
const summarySelect = { id: true, bookingCode: true, status: true, version: true, startAt: true, endAt: true, pendingExpiresAt: true, totalEstimatedAmount: true, recurringPlanId: true, occurrenceOrdinal: true,
  branchLocationSnapshot: true, branch: { select: branchSelect }, _count: { select: { booking_service_booking: true, appointment_change_request_booking: true, booking_status_history_booking: true } } } satisfies Prisma.BookingSelect;
// Own history cards need purchased labels without a detail request per row.
// Current catalogue eligibility must never remove a purchased unit. Staff.name
// is current resource metadata; service/Variant/Combo names are snapshots.
const mineSelect = { ...summarySelect, booking_service_booking: { take: 100, orderBy: [{ selectionOrder: 'asc' as const }, { unitOrdinal: 'asc' as const }], select: {
  id: true, selectionOrder: true, unitOrdinal: true, serviceId: true, variantId: true, comboId: true, serviceNameSnapshot: true, variantNameSnapshot: true, comboNameSnapshot: true,
  staffId: true, staff: { select: { id: true, name: true } } } } } satisfies Prisma.BookingSelect;
const detailSelect = { ...summarySelect, totalOriginalAmount: true, totalDiscountAmount: true, note: true, createdAt: true,
  branch: { select: { ...branchSelect, branch_booking_policy_branch: { select: { cancellationHours: true, rescheduleHours: true, earlyCheckInMinutes: true, noShowGraceMinutes: true } } } },
  deposit: { select: { cancellationHours: true } },
  booking_contact_booking: { select: { id: true, name: true, phone: true, email: true, address: true } },
  booking_service_booking: { take: 100, orderBy: [{ selectionOrder: 'asc' as const }, { unitOrdinal: 'asc' as const }], select: { id: true, selectionOrder: true, unitOrdinal: true, serviceId: true, variantId: true, comboId: true,
    serviceNameSnapshot: true, variantNameSnapshot: true, comboNameSnapshot: true, categorySnapshotId: true, categoryNameSnapshot: true, durationSnapshot: true, startAt: true, endAt: true, staffId: true, staff: { select: { id: true, name: true } },
    priceOriginalSnapshot: true, discountSnapshot: true, priceFinalSnapshot: true, promotionId: true, promotionNameSnapshot: true, promotionTypeSnapshot: true, promotionValueSnapshot: true } },
  appointment_change_request_booking: { take: 5, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], select: { id: true, requestType: true, status: true, version: true, reason: true, proposedStartAt: true, proposedEndAt: true, proposedStaffId: true, expiresAt: true, reviewedAt: true, reviewNote: true, createdAt: true } } } satisfies Prisma.BookingSelect;
const calendarSelect = { ...summarySelect, booking_contact_booking: { select: { name: true, phone: true } },
  booking_service_booking: { take: 100, orderBy: [{ selectionOrder: 'asc' as const }, { unitOrdinal: 'asc' as const }], select: { id: true, serviceId: true, staffId: true, staff: { select: { id: true, name: true } },
    selectionOrder: true, unitOrdinal: true, startAt: true, endAt: true, serviceNameSnapshot: true, comboNameSnapshot: true, durationSnapshot: true } } } satisfies Prisma.BookingSelect;
function projectBranch(branch: Prisma.BranchGetPayload<{ select: typeof branchSelect }>, snapshot: unknown) {
  return { id: branch.id, name: branch.name, address: bookingLocationAddress(snapshot, branch.address), timezone: branch.timezone, business: { id: branch.business.id, name: branch.business.name },
    available: !branch.deletedAt && !branch.business.deletedAt && branch.status === 'APPROVED' && branch.business.status === 'APPROVED' && (branch.district?.province.code === 'HCM' || branch.ward?.province.code === 'HCM') };
}
function projectSummary(booking: Prisma.BookingGetPayload<{ select: typeof summarySelect }>) {
  return { id: booking.id, bookingCode: booking.bookingCode, status: booking.status, version: booking.version, startAt: booking.startAt, endAt: booking.endAt, pendingExpiresAt: booking.pendingExpiresAt,
    recurringPlanId: booking.recurringPlanId, occurrenceOrdinal: booking.occurrenceOrdinal, totalEstimatedAmount: booking.totalEstimatedAmount.toFixed(2), branch: projectBranch(booking.branch, booking.branchLocationSnapshot), serviceUnitCount: booking._count.booking_service_booking,
    changeRequestCount: booking._count.appointment_change_request_booking, historyCount: booking._count.booking_status_history_booking };
}
function projectMine(booking: Prisma.BookingGetPayload<{ select: typeof mineSelect }>) {
  const { booking_service_booking: items, ...summary } = booking;
  if (!items.length || items.length !== booking._count.booking_service_booking) throw new InternalServerErrorException('Booking display units are unavailable');
  return { ...projectSummary(summary), items };
}
function projectCalendar(booking: Prisma.BookingGetPayload<{ select: typeof calendarSelect }>, now: Date) {
  return { ...projectSummary(booking), contact: booking.booking_contact_booking, items: booking.booking_service_booking, overrun: booking.status === 'CHECKED_IN' && +booking.endAt <= +now };
}
export { summarySelect as BOOKING_SUMMARY_SELECT, detailSelect as BOOKING_DETAIL_SELECT, projectSummary as projectBookingSummary };
export function projectBookingDetail(booking: Prisma.BookingGetPayload<{ select: typeof detailSelect }>) {
  const { booking_service_booking: items, booking_contact_booking: contact, appointment_change_request_booking: requests, ...summary } = booking;
  const policy=booking.branch.branch_booking_policy_branch;
  const cancellationHours=booking.deposit?.cancellationHours ?? policy?.cancellationHours ?? DEFAULT_POLICY.cancellationHours;
  const rescheduleHours=policy?.rescheduleHours ?? DEFAULT_POLICY.rescheduleHours;
  const earlyCheckInMinutes=policy?.earlyCheckInMinutes ?? DEFAULT_POLICY.earlyCheckInMinutes;
  const noShowGraceMinutes=policy?.noShowGraceMinutes ?? DEFAULT_POLICY.noShowGraceMinutes;
  return { ...projectSummary(summary), ...bookingChangeDeadlines(booking.startAt,cancellationHours,rescheduleHours), earlyCheckInMinutes, checkInAvailableAt:new Date(+booking.startAt-earlyCheckInMinutes*60000).toISOString(), noShowGraceMinutes, noShowAvailableAt:new Date(+booking.startAt+noShowGraceMinutes*60000).toISOString(), totalOriginalAmount: booking.totalOriginalAmount.toFixed(2), totalDiscountAmount: booking.totalDiscountAmount.toFixed(2), note: booking.note, createdAt: booking.createdAt, contact,
    items: items.map(item => ({ ...item, priceOriginalSnapshot: item.priceOriginalSnapshot.toFixed(2), discountSnapshot: item.discountSnapshot.toFixed(2), priceFinalSnapshot: item.priceFinalSnapshot.toFixed(2), promotionValueSnapshot: item.promotionValueSnapshot?.toFixed(2) ?? null })), recentChangeRequests: requests };
}
@Injectable()
export class BookingReaderService {
  constructor(private readonly prisma: PrismaService) {}
  async readSnapshot<T>(actor: Actor, work: (tx: Prisma.TransactionClient, now: Date) => Promise<T>) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const now = new Date();
      if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
      return work(tx, now);
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
  }
  private async owns(tx: Prisma.TransactionClient, actor: Actor, customerId: string, now: Date) {
    return actor.customerId === customerId && Boolean(await tx.customerProfile.findFirst({ where: { id: customerId, userId: actor.userId, deletedAt: null }, select: { id: true } }))
      && Boolean(await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'CUSTOMER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } }));
  }
  private own<T>(actor: Actor, work: (tx: Prisma.TransactionClient, customerId: string, now: Date) => Promise<T>) {
    return this.readSnapshot(actor, async (tx, now) => {
      return work(tx, await this.requireCustomerScope(tx, actor, now), now);
    });
  }
  async requireCustomerScope(tx: Prisma.TransactionClient, actor: Actor, now: Date) {
    if (!actor.customerId || !await this.owns(tx, actor, actor.customerId, now)) throw new ForbiddenException('Customer access required');
    return actor.customerId;
  }
  async requireSalonScope(tx: Prisma.TransactionClient, actor: Actor, branchId: string, now: Date) {
    if (typeof branchId !== 'string' || !isUUID(branchId)) throw new BadRequestException('A valid branch scope is required');
    const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null, business: { deletedAt: null } }, select: { id: true, businessId: true, business: { select: { owner: { select: { userId: true, deletedAt: true } } } } } });
    if (!branch) throw new NotFoundException('Branch not found');
    const owner = branch.business.owner.userId === actor.userId && !branch.business.owner.deletedAt;
    if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      { OR: [...(owner ? [{ role: { code: 'BUSINESS_OWNER' as const }, branchId: null }] : []), { role: { code: 'RECEPTIONIST' as const }, branchId: branch.id }] }] }, select: { id: true } })) throw new ForbiddenException('Salon read access required');
  }
  async requireBookingAccess(tx: Prisma.TransactionClient, actor: Actor, id: string, now: Date) {
    const ref = await tx.booking.findUnique({ where: { id }, select: { customerId: true, branchId: true } });
    if (!ref) throw new NotFoundException('Booking not found');
    if (await this.owns(tx, actor, ref.customerId, now)) return;
    try { await this.requireSalonScope(tx, actor, ref.branchId, now); }
    catch (error) { if (error instanceof ForbiddenException || error instanceof NotFoundException) throw new NotFoundException('Booking not found'); throw error; }
  }
  calendar(actor: Actor, branchId: string, query: CalendarRangeQuery) {
    const from = parseBookingInstant(query.from), to = parseBookingInstant(query.to);
    if (+from >= +to || +to - +from > 366 * 86400000) throw new BadRequestException('Calendar interval must be positive and at most 366 days');
    return this.readSnapshot(actor, async (tx, now) => {
      await this.requireSalonScope(tx, actor, branchId, now);
      const where: Prisma.BookingWhereInput = { branchId, startAt: { lt: to }, endAt: { gt: from }, ...(query.status ? { status: query.status } : {}), ...(query.staffId ? { booking_service_booking: { some: { staffId: query.staffId } } } : {}) };
      const total = await tx.booking.count({ where }), bookings = await tx.booking.findMany({ where, select: calendarSelect, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items: bookings.map(b => projectCalendar(b, now)), total, page: query.page, limit: query.limit, from, to, branchId };
    });
  }
  queue(actor: Actor, query: SalonQueueQuery) {
    return this.readSnapshot(actor, async (tx, now) => {
      await this.requireSalonScope(tx, actor, query.branchId, now);
      const where: Prisma.BookingWhereInput = { branchId: query.branchId, status: query.status ?? { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, ...(query.staffId ? { booking_service_booking: { some: { staffId: query.staffId } } } : {}) };
      const total = await tx.booking.count({ where }), bookings = await tx.booking.findMany({ where, select: calendarSelect, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items: bookings.map(b => projectCalendar(b, now)), total, page: query.page, limit: query.limit, branchId: query.branchId };
    });
  }
  mine(actor: Actor, query: MyBookingsQuery) {
    const from = query.from ? parseBookingInstant(query.from) : null, to = query.to ? parseBookingInstant(query.to) : null;
    if (Boolean(from) !== Boolean(to) || (from && to && (+from >= +to || +to - +from > 366 * 86400000))) throw new BadRequestException('Provide both dates in a positive interval up to 366 days');
    return this.own(actor, async (tx, customerId, now) => {
      const tab: Prisma.BookingWhereInput = query.tab === 'upcoming' ? { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, endAt: { gt: now } } : query.tab === 'overdue' ? { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, endAt: { lte: now } } : query.tab === 'completed' ? { status: 'COMPLETED' } : query.tab === 'cancelled' ? { status: { in: ['CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'] } } : {};
      const where: Prisma.BookingWhereInput = { customerId, AND: [tab, { ...(query.status ? { status: query.status } : {}), ...(query.branchId ? { branchId: query.branchId } : {}), ...(from && to ? { startAt: { gte: from, lt: to } } : {}) },
        ...(query.futureOnly === 'true' ? [{ startAt: { gt: now } }] : [])] };
      const direction = query.tab === 'upcoming' ? 'asc' as const : 'desc' as const;
      const total = await tx.booking.count({ where }), bookings = await tx.booking.findMany({ where, select: mineSelect, orderBy: [{ startAt: direction }, { id: direction }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items: bookings.map(projectMine), total, page: query.page, limit: query.limit, tab: query.tab, serverNow: now.toISOString() };
    });
  }
  ownCalendarSummary(actor: Actor, query: OwnCalendarSummaryQuery) {
    const from = parseBookingInstant(query.from), to = parseBookingInstant(query.to), day = 86400000, hcmOffset = 7 * 3600000;
    if (+from >= +to || +to - +from > 42 * day || (+from + hcmOffset) % day !== 0 || (+to + hcmOffset) % day !== 0
      || !/^(?!0000)\d{4}-/.test(from.toISOString()) || !/^(?!0000)\d{4}-/.test(to.toISOString()))
      throw new BadRequestException('Provide a positive interval up to42 whole HCMC calendar days');
    if (query.branchId !== undefined && (typeof query.branchId !== 'string' || !isUUID(query.branchId))) throw new BadRequestException('Invalid Branch filter');
    const branchId = query.branchId?.toLowerCase() ?? null;
    return this.own(actor, async (tx, customerId) => {
      // Aggregate every matching Booking in PostgreSQL. The bounded result is
      // at most42 dates x8 statuses, independent of history/page size.
      const groups = await tx.$queryRaw<{ day: string; status: BookingStatus; count: bigint }[]>(Prisma.sql`
        SELECT to_char(start_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day, status, count(*)::bigint AS count
        FROM bookings WHERE customer_id=${customerId}::uuid AND start_at>=${from} AND start_at<${to}
        ${branchId === null ? Prisma.empty : Prisma.sql`AND branch_id=${branchId}::uuid`}
        GROUP BY day, status ORDER BY day, status`);
      const days = new Map<string, { date: string; totalBookings: number; byStatus: Record<BookingStatus, number> }>();
      let totalBookings = 0;
      for (const group of groups) {
        const count = Number(group.count);
        if (!Object.values(BookingStatus).includes(group.status) || !Number.isSafeInteger(count) || count < 1) throw new InternalServerErrorException('Invalid calendar aggregate');
        let value = days.get(group.day);
        if (!value) { value = { date: group.day, totalBookings: 0, byStatus: Object.fromEntries(Object.values(BookingStatus).map(status => [status, 0])) as Record<BookingStatus, number> }; days.set(group.day, value); }
        value.byStatus[group.status] = count; value.totalBookings += count; totalBookings += count;
        if (!Number.isSafeInteger(value.totalBookings) || !Number.isSafeInteger(totalBookings)) throw new InternalServerErrorException('Calendar aggregate exceeds supported count');
      }
      return { from: from.toISOString(), to: to.toISOString(), branchId, timezone: 'Asia/Ho_Chi_Minh' as const, totalBookings, days: [...days.values()],
        metric: 'Booking count by HCMC start date; includes terminal history and deleted salon references' };
    });
  }
  detail(actor: Actor, id: string) {
    return this.readSnapshot(actor, async (tx, now) => {
      await this.requireBookingAccess(tx, actor, id, now);
      const booking = await tx.booking.findUnique({ where: { id }, select: detailSelect });
      if (!booking) throw new NotFoundException('Booking not found');
      return projectBookingDetail(booking);
    });
  }
  history(actor: Actor, id: string, query: BookingPageQuery) {
    return this.readSnapshot(actor, async (tx, now) => {
      await this.requireBookingAccess(tx, actor, id, now);
      const where = { bookingId: id }, total = await tx.bookingStatusHistory.count({ where }), items = await tx.bookingStatusHistory.findMany({ where, select: { id: true, fromStatus: true, toStatus: true, reason: true, occurredAt: true }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items, total, page: query.page, limit: query.limit };
    });
  }
}
