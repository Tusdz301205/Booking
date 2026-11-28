import {rescheduleTiming,assertHeldRescheduleDeposit} from './late-reschedule.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { CreateChangeRequestBody } from './dto/change-request.dto.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { addBookingMinutes, assertBookingPolicy, assertBranchWindow, assertCustomerCutoff, localBookingDay, parseBookingInstant } from './bookings.validation.js';
import { BookingUnit, loadBookingSelection } from './booking-selection.js';
import { allocateSlotStaff } from './available-slots.service.js';
import { recordLateCancellationRequest } from './customer-booking-policy.js';
import { expireChangeRequests } from './change-request-expiry.js';
const receipt = (request: { id: string; bookingId: string; resultVersion: number }) => ({ id: request.id, bookingId: request.bookingId, resultVersion: request.resultVersion });
@Injectable()
export class ChangeRequestsService {
  constructor(private readonly prisma: PrismaService) {}
  async create(actor: Actor, bookingId: string, key: unknown, body: CreateChangeRequestBody) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(key)) throw new BadRequestException('A valid Idempotency-Key is required');
    const reason = body.reason.normalize('NFC').trim();
    if (!reason) throw new BadRequestException('Request reason is required');
    const proposedStartAt = body.proposedStartAt ? parseBookingInstant(body.proposedStartAt) : null;
    if (body.requestType === 'RESCHEDULE' && !proposedStartAt || body.requestType === 'CANCEL' && (body.proposedStartAt !== undefined || body.proposedStaffId !== undefined)) throw new BadRequestException('Invalid proposed appointment fields');
    if(body.requestType==='CANCEL'&&body.allowLateReschedule!==undefined)throw new BadRequestException('Late reschedule consent only applies to rescheduling');
    const proposedStaffId = body.proposedStaffId?.toLowerCase() ?? null;
    const hash = (value: string) => createHash('sha256').update(value).digest('hex'), keyHash = hash('beautybook:change:create:v1\0' + actor.userId.toLowerCase() + '\0' + key);
    const requestFingerprint = hash(JSON.stringify({ version: 1, bookingId: bookingId.toLowerCase(), requestType: body.requestType,
      expectedBookingVersion: body.expectedBookingVersion, proposedStartAt: proposedStartAt?.toISOString() ?? null, proposedStaffId, reason,...(body.allowLateReschedule===true?{allowLateReschedule:true}:{}) }));
    let replayOnly = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const customerId = await lockCustomer(tx, actor);
          const replay = await tx.appointmentChangeRequest.findUnique({ where: { requestedById_keyHash: { requestedById: actor.userId, keyHash } }, select: { id: true, bookingId: true, resultVersion: true, requestFingerprint: true } });
          if (replay) {
            if (replay.requestFingerprint !== requestFingerprint) throw new ConflictException('Idempotency-Key payload differs');
            return receipt(replay);
          }
          if (replayOnly) throw new ConflictException('Change request command could not be resolved');
          const ref = await tx.booking.findUnique({ where: { id: bookingId }, select: { customerId: true, branchId: true, branch: { select: { businessId: true } } } });
          if (!ref) throw new NotFoundException('Booking not found');
          if (ref.customerId !== customerId) throw new ForbiddenException('Booking access denied');
          await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.branch.businessId}::uuid`;
          await tx.$queryRaw`SELECT id FROM branches WHERE id=${ref.branchId}::uuid FOR UPDATE`;
          await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${ref.branchId}::uuid`;
          const branch = await tx.branch.findFirst({ where: { id: ref.branchId, deletedAt: null, business: { deletedAt: null } }, include: { business: { include: { owner: { select: { userId: true } } } } } });
          if (!branch) throw new NotFoundException('Booking tenant is unavailable');
          const items = await tx.bookingService.findMany({ where: { bookingId }, orderBy: [{ selectionOrder: 'asc' }, { unitOrdinal: 'asc' }], take: 101 });
          if (!items.length || items.length > 100) throw new ConflictException('Unsupported purchased selection');
          const staffIds = [...new Set([...items.map(i => i.staffId), ...(proposedStaffId ? [proposedStaffId] : [])])].sort();
          await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(staffIds.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`);
          await tx.$queryRaw`SELECT id FROM bookings WHERE id=${bookingId}::uuid FOR UPDATE`;
          await lockCustomer(tx, actor);
          const now = new Date(), booking = await tx.booking.findUnique({ where: { id: bookingId } });
          if (!booking) throw new NotFoundException('Booking not found');
          if (booking.version !== body.expectedBookingVersion || !['PENDING', 'CONFIRMED'].includes(booking.status) || +booking.startAt <= +now) throw new ConflictException('Booking changed or already started');
          if (booking.status === 'PENDING' && (!booking.pendingExpiresAt || +booking.pendingExpiresAt <= +now)) throw new ConflictException('Pending booking hold has expired');
          const policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
          let proposedEndAt: Date | null = null;
          let timing:ReturnType<typeof rescheduleTiming>|undefined;
          if (body.requestType === 'RESCHEDULE') {
            timing=rescheduleTiming(booking.startAt,now,policy.rescheduleHours);
            if(timing.lateReschedule&&body.allowLateReschedule!==true)throw new ConflictException('Đã quá hạn đổi lịch. Tải lại giờ trống để xác nhận gửi yêu cầu đổi muộn.');
            if(timing.lateReschedule)assertHeldRescheduleDeposit(await tx.bookingDeposit.findUnique({where:{bookingId}}));
            assertBookingPolicy(proposedStartAt!, now, policy);
            if (+proposedStartAt! === +booking.startAt && (!proposedStaffId || items.every(i => i.staffId === proposedStaffId))) throw new BadRequestException('Proposed appointment is unchanged');
            // Validate live service/variant public eligibility, but preserve all
            // purchased durations/prices/names rather than reprice the visit.
            await loadBookingSelection(tx, branch.id, items.map(i => ({ serviceId: i.serviceId, ...(i.variantId ? { variantId: i.variantId } : {}), quantity: 1 })));
            const units: BookingUnit[] = items.map(i => ({ selectionOrder: i.selectionOrder, unitOrdinal: i.unitOrdinal, serviceId: i.serviceId, variantId: i.variantId,
              requestedStaffId: proposedStaffId ?? i.staffId, serviceName: i.serviceNameSnapshot, variantName: i.variantNameSnapshot, categoryId: i.categorySnapshotId, categoryName: i.categoryNameSnapshot,
              durationMinutes: i.durationSnapshot, basePrice: i.priceOriginalSnapshot }));
            proposedEndAt = addBookingMinutes(proposedStartAt!, units.reduce((n, u) => n + u.durationMinutes, 0));
            const day = localBookingDay(proposedStartAt!), date = new Date(day + 'T00:00:00Z'), weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: date.getUTCDay() } } }), holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
            assertBranchWindow(proposedStartAt!, proposedEndAt, weekly, holiday, branch.timezone);
            if (!(await allocateSlotStaff(tx, branch.id, day, [proposedStartAt!], units, policy.defaultBufferMinutes, now, bookingId)).length) throw new ConflictException('Proposed appointment is unavailable');
            if (await tx.booking.findFirst({ where: { id: { not: bookingId }, customerId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, startAt: { lt: proposedEndAt }, endAt: { gt: proposedStartAt! } }, select: { id: true } })) throw new ConflictException('Customer proposed appointment overlaps');
          }
          const expired = await expireChangeRequests(tx, { bookingId, dueOnly: true, now, actorId: actor.userId });
          if (await tx.appointmentChangeRequest.findFirst({ where: { bookingId, status: 'PENDING' }, select: { id: true } })) throw new ConflictException('A change request is already pending');
          const expiresAt = new Date(Math.min(+now + 86400000, +booking.startAt, proposedStartAt ? +proposedStartAt : Infinity, booking.status === 'PENDING' ? +booking.pendingExpiresAt! : Infinity));
          const request = await tx.appointmentChangeRequest.create({ data: { bookingId, requestedById: actor.userId, requestType: body.requestType, proposedStartAt, proposedEndAt, proposedStaffId, reason, expiresAt, keyHash, requestFingerprint,createdAt:now,...timing } });
          if (body.requestType === 'CANCEL') await recordLateCancellationRequest(tx, request.id, actor.userId, now);
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_CHANGE_REQUEST_CREATE', entityType: 'AppointmentChangeRequest', entityId: request.id,
            metadata: { bookingId, requestType: body.requestType,lateReschedule:timing?.lateReschedule??false,rescheduleDeadlineAt:timing?.rescheduleDeadlineAt.toISOString()??null, expiredRequests: expired.count } } });
          const recipients = await tx.userRole.findMany({ where: { businessId: branch.businessId, user: { isActive: true, deletedAt: null }, AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
            { OR: [{ role: { code: 'BUSINESS_OWNER' }, branchId: null, userId: branch.business.owner.userId }, { role: { code: 'RECEPTIONIST' }, branchId: branch.id }] }] }, select: { userId: true }, distinct: ['userId'] });
          for (const { userId } of recipients) await tx.notificationOutbox.create({ data: { eventType: 'BOOKING_CHANGE_REQUESTED', aggregateId: request.id, changeRequestId: request.id, bookingId, userId,
            dedupeKey: `BOOKING_CHANGE_REQUESTED:${request.id}:${userId}`, payload: { bookingId, changeRequestId: request.id, branchId: branch.id, requestType: body.requestType } } });
          return receipt(request);
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        const kind = classifyBookingDatabaseFailure(error, 'AppointmentChangeRequest');
        if (kind !== 'RETRY_TRANSACTION' && kind !== 'COMMAND_EXISTS') throw error;
        if (kind === 'COMMAND_EXISTS') replayOnly = true;
        if (attempt === 3) throw new ConflictException('Booking changed concurrently; retry the same command');
        await setTimeout(10 * (attempt + 1));
      }
    }
    throw new ConflictException('Change request could not be created');
  }
}
