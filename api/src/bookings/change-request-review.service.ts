import {assertHeldRescheduleDeposit,assertLateRescheduleApproval} from './late-reschedule.js';
import { depositTransition } from '../payments/deposit-core.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { BookingUnit, loadBookingSelection } from './booking-selection.js';
import { addBookingMinutes, assertBookingPolicy, assertBranchWindow, assertCustomerCutoff, localBookingDay } from './bookings.validation.js';
import { allocateSlotStaff } from './available-slots.service.js';
import { ReviewChangeRequestBody } from './dto/change-request.dto.js';
import { expireChangeRequests } from './change-request-expiry.js';
@Injectable()
export class ChangeRequestReviewService {
  constructor(private readonly prisma: PrismaService) {}
  async approve(actor: Actor, requestId: string, input: ReviewChangeRequestBody) {
    return this.decide(actor, requestId, input, 'APPROVED');
  }
  async reject(actor: Actor, requestId: string, input: ReviewChangeRequestBody) {
    if (!input.reviewNote?.trim()) throw new BadRequestException('Rejection note is required');
    return this.decide(actor, requestId, input, 'REJECTED');
  }
  private async decide(actor: Actor, requestId: string, input: ReviewChangeRequestBody, decision: 'APPROVED' | 'REJECTED') {
    const reviewNote = input.reviewNote?.normalize('NFC').trim() || null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const ref = await tx.appointmentChangeRequest.findUnique({ where: { id: requestId }, select: { bookingId: true, proposedStaffId: true,
            booking: { select: { customerId: true, branchId: true, customer: { select: { userId: true } }, branch: { select: { businessId: true } } } } } });
          if (!ref) throw new NotFoundException('Change request not found');
          await tx.$queryRaw`SELECT id FROM users WHERE id IN (${actor.userId}::uuid,${ref.booking.customer.userId}::uuid) ORDER BY id FOR NO KEY UPDATE`;
          await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${ref.booking.customerId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.booking.branch.businessId}::uuid`;
          await tx.$queryRaw`SELECT id FROM branches WHERE id=${ref.booking.branchId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${ref.booking.branchId}::uuid`;
          const items = await tx.bookingService.findMany({ where: { bookingId: ref.bookingId }, orderBy: [{ selectionOrder: 'asc' }, { unitOrdinal: 'asc' }], take: 101 });
          if (!items.length || items.length > 100) throw new ConflictException('Unsupported purchased selection');
          const staffIds = [...new Set([...items.map(i => i.staffId), ...(ref.proposedStaffId ? [ref.proposedStaffId] : [])])].sort();
          await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(staffIds.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`);
          await tx.$queryRaw`SELECT id FROM bookings WHERE id=${ref.bookingId}::uuid FOR UPDATE`;
          await tx.$queryRaw`SELECT id FROM appointment_change_requests WHERE id=${requestId}::uuid FOR UPDATE`;
          const branch = await tx.branch.findFirst({ where: { id: ref.booking.branchId, deletedAt: null, business: { deletedAt: null } }, include: { business: { include: { owner: { select: { userId: true, deletedAt: true } } } } } });
          if (!branch) throw new NotFoundException('Booking tenant is unavailable');
          await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=${actor.userId}::uuid AND g.business_id=${branch.businessId}::uuid
            AND ((r.code='BUSINESS_OWNER' AND g.branch_id IS NULL) OR (r.code='RECEPTIONIST' AND g.branch_id=${branch.id}::uuid)) ORDER BY g.id FOR SHARE OF g`;
          const now = new Date();
          if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
          const owner = branch.business.owner.userId === actor.userId && !branch.business.owner.deletedAt && await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } });
          const receptionist = await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: branch.id, role: { code: 'RECEPTIONIST' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } });
          if (!owner && !receptionist) throw new ForbiddenException('Change review access required');
          const request = await tx.appointmentChangeRequest.findUnique({ where: { id: requestId } }), booking = await tx.booking.findUnique({ where: { id: ref.bookingId } });
          if (!request || !booking) throw new NotFoundException('Change request not found');
          if (request.status !== 'PENDING' || request.version !== input.expectedVersion || +request.expiresAt <= +now || booking.version !== input.expectedBookingVersion || !['PENDING', 'CONFIRMED'].includes(booking.status) || +booking.startAt <= +now) throw new ConflictException('Request or booking changed/expired');
          if (booking.status === 'PENDING' && (!booking.pendingExpiresAt || +booking.pendingExpiresAt <= +now)) throw new ConflictException('Pending booking hold has expired');
          if (decision === 'REJECTED' && request.requestType === 'CANCEL' && await tx.bookingViolationEvent.findFirst({ where: { sourceRequestId: request.id, type: 'LATE_CANCELLATION', voidedAt: null }, select: { id: true } })) throw new ConflictException('Effective late cancellation must be approved or reviewed through an audited violation correction');
          const policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
          let startAt = booking.startAt, endAt = booking.endAt, assignments: { staffId: string; start: string; end: string }[] = [];
          const moving = decision === 'APPROVED' && request.requestType === 'RESCHEDULE';
          if (moving) {
            if (!request.proposedStartAt || !request.proposedEndAt) throw new ConflictException('Invalid stored proposal');
            if(request.lateReschedule){
              assertLateRescheduleApproval(Boolean(owner),input.approveLateReschedule,reviewNote);
              assertHeldRescheduleDeposit(await tx.bookingDeposit.findUnique({where:{bookingId:booking.id}}));
            }else if(request.rescheduleDeadlineAt){
              if(+request.createdAt>+request.rescheduleDeadlineAt)throw new ConflictException('Request deadline snapshot is invalid');
            }else assertCustomerCutoff(booking.startAt,request.createdAt,policy.rescheduleHours);
            assertBookingPolicy(request.proposedStartAt, now, policy);
            await loadBookingSelection(tx, branch.id, items.map(i => ({ serviceId: i.serviceId, ...(i.variantId ? { variantId: i.variantId } : {}), quantity: 1 })));
            const units: BookingUnit[] = items.map(i => ({ selectionOrder: i.selectionOrder, unitOrdinal: i.unitOrdinal, serviceId: i.serviceId, variantId: i.variantId, requestedStaffId: request.proposedStaffId ?? i.staffId,
              serviceName: i.serviceNameSnapshot, variantName: i.variantNameSnapshot, categoryId: i.categorySnapshotId, categoryName: i.categoryNameSnapshot, durationMinutes: i.durationSnapshot, basePrice: i.priceOriginalSnapshot }));
            startAt = request.proposedStartAt; endAt = addBookingMinutes(startAt, units.reduce((n, u) => n + u.durationMinutes, 0));
            if (+endAt !== +request.proposedEndAt) throw new ConflictException('Proposal duration changed');
            const day = localBookingDay(startAt), date = new Date(day + 'T00:00:00Z'), weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: date.getUTCDay() } } }), holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
            assertBranchWindow(startAt, endAt, weekly, holiday, branch.timezone);
            const available = (await allocateSlotStaff(tx, branch.id, day, [startAt], units, policy.defaultBufferMinutes, now, booking.id))[0];
            if (!available) throw new ConflictException('Proposed appointment is unavailable');
            assignments = available.assignments;
            if (await tx.booking.findFirst({ where: { id: { not: booking.id }, customerId: booking.customerId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { id: true } })) throw new ConflictException('Customer proposed appointment overlaps');
          }
          const cancelling = decision === 'APPROVED' && request.requestType === 'CANCEL';
          if (cancelling) await depositTransition(tx, booking.id, 'CANCELLED', {customerCancelled:true, requestedAt:request.createdAt, now,actorId:actor.userId});
          const updated = decision === 'APPROVED' ? await tx.booking.update({ where: { id: booking.id }, data: { ...(cancelling ? { status: 'CANCELLED', pendingExpiresAt: null } : { startAt, endAt }), version: { increment: 1 } }, select: { version: true, status: true } }) : { version: booking.version, status: booking.status };
          if (moving) for (const [index, item] of items.entries()) {
            const assigned = assignments[index];
            await tx.bookingService.update({ where: { id: item.id }, data: { startAt: new Date(assigned.start), endAt: new Date(assigned.end), staffId: assigned.staffId } });
          }
          const reviewed = await tx.appointmentChangeRequest.update({ where: { id: request.id }, data: { status: decision, reviewedById: actor.userId, reviewedAt: now, reviewNote, version: { increment: 1 } }, select: { id: true, bookingId: true, status: true, version: true } });
          if (decision === 'APPROVED') {
            // The approved request is already terminal, so only pending
            // siblings are expired with their audit/outbox in this same tx.
            await expireChangeRequests(tx, { bookingId: booking.id, dueOnly: false, now, actorId: actor.userId });
            await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, actorId: actor.userId, fromStatus: booking.status, toStatus: updated.status, reason: 'CHANGE_REQUEST_APPROVED' + (reviewNote ? ': ' + reviewNote : ''), occurredAt: now } });
          }
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_CHANGE_REQUEST_' + decision, entityType: 'AppointmentChangeRequest', entityId: request.id,
            metadata: { bookingId: booking.id, requestType: request.requestType,lateReschedule:request.lateReschedule,exceptionApproved:moving&&request.lateReschedule,reviewNote, bookingVersion: updated.version,
              before: { status: booking.status, version: booking.version, startAt: booking.startAt.toISOString(), endAt: booking.endAt.toISOString(),
                items: items.map(i => ({ id: i.id, staffId: i.staffId, startAt: i.startAt.toISOString(), endAt: i.endAt.toISOString() })) },
              after: { status: updated.status, version: updated.version, startAt: startAt.toISOString(), endAt: endAt.toISOString(),
                items: items.map((i, index) => ({ id: i.id, staffId: moving ? assignments[index].staffId : i.staffId,
                  startAt: moving ? new Date(assignments[index].start).toISOString() : i.startAt.toISOString(),
                  endAt: moving ? new Date(assignments[index].end).toISOString() : i.endAt.toISOString() })) } } } });
          await tx.notificationOutbox.create({ data: { eventType: 'BOOKING_CHANGE_' + decision, aggregateId: request.id, changeRequestId: request.id, bookingId: booking.id, userId: ref.booking.customer.userId,
            dedupeKey: `BOOKING_CHANGE_${decision}:${request.id}:${ref.booking.customer.userId}`, payload: { bookingId: booking.id, changeRequestId: request.id, branchId: branch.id, requestType: request.requestType } } });
          return { ...reviewed, bookingVersion: updated.version };
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        const kind = classifyBookingDatabaseFailure(error);
        if (kind === 'CAPACITY_CONFLICT') throw new ConflictException('Proposed appointment is unavailable');
        if (kind !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Request changed concurrently; reload before reviewing');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Request could not be approved');
  }
}
