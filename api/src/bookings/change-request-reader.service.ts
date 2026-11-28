import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { BookingReaderService, BOOKING_SUMMARY_SELECT, BOOKING_DETAIL_SELECT, projectBookingSummary, projectBookingDetail } from './booking-reader.service.js';
import { ChangeRequestHistoryQuery, MyChangeRequestsQuery, SalonChangeRequestsQuery } from './dto/change-request.dto.js';
const summarySelect = { lateReschedule:true,rescheduleDeadlineAt:true,id: true, bookingId: true, requestType: true, status: true, version: true, reason: true, proposedStartAt: true, proposedEndAt: true, proposedStaffId: true, proposedStaff: { select: { id: true, name: true } },
  expiresAt: true, reviewedAt: true, reviewNote: true, createdAt: true, updatedAt: true,
  booking_violation_event_sourceRequest: { select: { bookingId: true, type: true, points: true, occurredAt: true, voidedAt: true } },
  booking: { select: { ...BOOKING_SUMMARY_SELECT, booking_contact_booking: { select: { name: true, phone: true } } } } } satisfies Prisma.AppointmentChangeRequestSelect;
const detailSelect = { ...summarySelect, booking: { select: BOOKING_DETAIL_SELECT } } satisfies Prisma.AppointmentChangeRequestSelect;
function project(request: Prisma.AppointmentChangeRequestGetPayload<{ select: typeof summarySelect }>, now: Date) {
  const booking = request.booking, linked = request.booking_violation_event_sourceRequest, event = linked?.bookingId === request.bookingId ? linked : null;
  const pendingEffective = request.status === 'PENDING' && +request.expiresAt > +now && +booking.startAt > +now && !booking.branch.deletedAt && !booking.branch.business.deletedAt
    && (booking.status === 'CONFIRMED' || booking.status === 'PENDING' && Boolean(booking.pendingExpiresAt && +booking.pendingExpiresAt > +now));
  return { lateReschedule:request.lateReschedule,rescheduleDeadlineAt:request.rescheduleDeadlineAt,id: request.id, bookingId: request.bookingId, requestType: request.requestType, status: request.status, version: request.version, reason: request.reason,
    proposedStartAt: request.proposedStartAt, proposedEndAt: request.proposedEndAt, proposedStaffId: request.proposedStaffId, proposedStaff: request.proposedStaff,
    expiresAt: request.expiresAt, reviewedAt: request.reviewedAt, reviewNote: request.reviewNote, createdAt: request.createdAt, updatedAt: request.updatedAt, pendingEffective,
    rejectionBlockedByViolation: request.status === 'PENDING' && request.requestType === 'CANCEL' && Boolean(event && event.type === 'LATE_CANCELLATION' && !event.voidedAt),
    violation: event ? { type: event.type, points: event.points, occurredAt: event.occurredAt, voidedAt: event.voidedAt } : null,
    booking: { ...projectBookingSummary(booking), contact: booking.booking_contact_booking } };
}
@Injectable()
export class ChangeRequestReaderService {
  constructor(private readonly reader: BookingReaderService) {}
  private async page(tx: Prisma.TransactionClient, where: Prisma.AppointmentChangeRequestWhereInput, query: ChangeRequestHistoryQuery, now: Date, oldest = false) {
    const total = await tx.appointmentChangeRequest.count({ where }), direction = oldest ? 'asc' as const : 'desc' as const;
    const requests = await tx.appointmentChangeRequest.findMany({ where, select: summarySelect, orderBy: [{ createdAt: direction }, { id: direction }], skip: (query.page - 1) * query.limit, take: query.limit });
    return { items: requests.map(r => project(r, now)), total, page: query.page, limit: query.limit, serverNow: now };
  }
  mine(actor: Actor, query: MyChangeRequestsQuery) {
    return this.reader.readSnapshot(actor, async (tx, now) => {
      const customerId = await this.reader.requireCustomerScope(tx, actor, now);
      return this.page(tx, { booking: { customerId, ...(query.branchId ? { branchId: query.branchId } : {}) }, ...(query.bookingId ? { bookingId: query.bookingId } : {}),
        ...(query.status === 'ALL' ? {} : { status: query.status }), ...(query.requestType ? { requestType: query.requestType } : {}) }, query, now);
    });
  }
  queue(actor: Actor, query: SalonChangeRequestsQuery) {
    return this.reader.readSnapshot(actor, async (tx, now) => {
      await this.reader.requireSalonScope(tx, actor, query.branchId, now);
      const status = query.status ?? 'PENDING', effective = status === 'PENDING';
      const booking: Prisma.BookingWhereInput = { branchId: query.branchId, ...(effective ? { startAt: { gt: now }, OR: [{ status: 'CONFIRMED' }, { status: 'PENDING', pendingExpiresAt: { gt: now } }] } : {}) };
      const result = await this.page(tx, { booking, ...(query.bookingId ? { bookingId: query.bookingId } : {}), ...(status === 'ALL' ? {} : { status }),
        ...(effective ? { expiresAt: { gt: now } } : {}), ...(query.requestType ? { requestType: query.requestType } : {}) }, query, now, effective);
      return { ...result, effectivePendingOnly: effective };
    });
  }
  history(actor: Actor, id: string, query: ChangeRequestHistoryQuery) {
    return this.reader.readSnapshot(actor, async (tx, now) => {
      await this.reader.requireBookingAccess(tx, actor, id, now);
      return this.page(tx, { bookingId: id, ...(query.status === 'ALL' ? {} : { status: query.status }), ...(query.requestType ? { requestType: query.requestType } : {}) }, query, now);
    });
  }
  detail(actor: Actor, id: string) {
    return this.reader.readSnapshot(actor, async (tx, now) => {
      const ref = await tx.appointmentChangeRequest.findUnique({ where: { id }, select: { bookingId: true } });
      if (!ref) throw new NotFoundException('Change request not found');
      await this.reader.requireBookingAccess(tx, actor, ref.bookingId, now);
      const request = await tx.appointmentChangeRequest.findUnique({ where: { id }, select: detailSelect });
      if (!request) throw new NotFoundException('Change request not found');
      return { ...project(request, now), booking: projectBookingDetail(request.booking), serverNow: now };
    });
  }
}
