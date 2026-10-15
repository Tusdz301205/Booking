import { Injectable, BadRequestException, NotFoundException, ConflictException, Optional, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { bookingPolicyFromBranch, bookingPolicySummarySelect } from '../branches/branch-settings.mapper';
import { guestContactSnapshot } from './guest-contact-snapshot';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { SchedulerGateway } from '../scheduler/scheduler.gateway';
import {
  assertCustomerNotDoubleBooked,
  assertFutureAppointment,
  assertNoOverlap,
  assertStatusTransition,
  assertActorStatusTransition,
  assertTimeAllowedForStatusTransition,
  evaluateTimeAllowedForStatusTransition,
  assertValidDuration,
  evaluateCancelPolicy,
  validateStaffForService,
  BLOCKING_BOOKING_STATUSES,
} from './bookings.validation';
import {
  resolveCancellationPolicy,
  resolveRescheduleCutoffHours,
} from '../common/utils/policy';
import { auditLog } from '../common/utils/audit';
import {
  notifyBookingBothParties,
  notifyBookingCustomer,
  notifySalonMembers,
} from '../common/utils/notify';
import {
  appointmentDateFromInstant,
  appointmentTimeFromInstant,
  combineAppointmentDateTime,
  normalizeAppointmentForStorage,
  sameAppointmentDate,
  toBookingInterval,
} from '../common/utils/booking-datetime';
import { withSerializableTransaction } from '../common/utils/serializable-transaction';
import { reserveRecurringOccurrence } from '../recurring/recurring-creation-fence';
import { assertBookingChannelAllowed } from './booking-channel-policy';
import { assertBookingAdvance, bookingLeadMilliseconds, type BookingLeadContext } from './booking-lead-policy';
import { assertUnstartedBookingItems } from './booking-schedule-integrity';
import { auditProviderReassignment } from './booking-provider-audit';
import { queueProviderReassignment } from './booking-provider-notifications';
import { CANCELLED_BOOKING_OUTCOMES, cancelUnfinishedBookingItems } from './booking-item-lifecycle';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { PaymentsService } from '../payments/payments.service';
import { PricingEngineService } from '../promotions/pricing-engine.service';
import { applyServicePriceRules } from '../services/service-price-rules';
import { assertCustomerDirectCancellation } from './customer-cancellation-policy';
import { bookingViolationSummary, recordBookingViolation } from './booking-violation-policy';
import { assertCustomerSelfBookingAllowed } from './customer-booking-policy';
import { BOOKING_TIMING_AUDIT_INCLUDE, bookingItemActualTiming, withBookingTiming } from './booking-actual-timing';
import { attendedHistoryWhere, bookingAttendance } from './booking-attendance';
import { staffBookingView } from './staff-booking-view';
import { assertMobileOwnerWithoutFinance } from './mobile-owner-finance-guard';
import { emitCommittedBookingUpdate, emitCommittedBookingUpdates } from './booking-realtime';
import { assertPendingHoldAllowsScheduling } from './pending-hold-guard';

const BOOKING_BRANCH_POLICY_SELECT = {
  ...bookingPolicySummarySelect,
  bookingPolicyOverbookingEnabled: true,
  bookingPolicyMaxOverbookedSlots: true,
} as const satisfies Prisma.BranchSelect;

type BookingTimelineItem = {
  id: string;
  serviceId: string;
  staffId: string | null;
  itemStartAt: Date | null;
  itemEndAt: Date | null;
  durationMinutes: number;
  transitionMinutes: number;
  sortOrder: number;
  status: string;
  revision: number;
};

function shiftBookingTimeline(
  items: BookingTimelineItem[],
  currentStart: Date,
  nextStart: Date,
) {
  const shiftMs = nextStart.getTime() - currentStart.getTime();
  let fallbackCursor = currentStart;
  return [...items]
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id))
    .map((item) => {
      const oldStart = item.itemStartAt ?? fallbackCursor;
      const oldEnd = item.itemEndAt ?? new Date(oldStart.getTime() + item.durationMinutes * 60_000);
      fallbackCursor = new Date(oldEnd.getTime() + item.transitionMinutes * 60_000);
      return {
        ...item,
        nextStart: new Date(oldStart.getTime() + shiftMs),
        nextEnd: new Date(oldEnd.getTime() + shiftMs),
      };
    });
}

@Injectable()
export class BookingsService {
  private readonly remediationLogger = new Logger(BookingsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly schedulerGateway: SchedulerGateway,
    private readonly platformSettings: PlatformSettingsService,
    private readonly pricingEngine: PricingEngineService,
    @Optional() private readonly payments?: PaymentsService,
  ) {}

  /** Chỉ lịch còn trong vòng đời vận hành mới được đổi giờ, đổi thời lượng
   * hoặc phân công lại nhân viên. Các trạng thái kết thúc là bất biến. */
  private assertMutableScheduleStatus(status: string) {
    if (!(BLOCKING_BOOKING_STATUSES as readonly string[]).includes(status)) {
      throw new ConflictException('Lịch hẹn đã kết thúc hoặc không còn cho phép chỉnh sửa');
    }
  }

  /**
   * Lấy danh sách lịch hẹn cho Admin (có filter, search, sort, phân trang)
   * + hỗ trợ filter cứng theo multi-tenancy.
   *
   * @param query.customerId - chỉ Customer
   * @param query.allowedBranchIds - chỉ các branch thuộc salon của Owner/Staff/Admin
   */
  async findAll(query: {
    search?: string;
    status?: string;
    branchId?: string;
    categoryId?: string;
    canonicalServiceId?: string;
    serviceId?: string;
    businessId?: string;
    customerQuery?: string;
    source?: string;
    dateFrom?: string;
    dateTo?: string;
    sortOrder?: 'newest' | 'oldest' | 'appointment';
    page?: number;
    limit?: number;
    customerId?: string;
    allowedBranchIds?: string[];
    staffId?: string;
  }) {
    const {
      search,
      status,
      branchId,
      categoryId,
      canonicalServiceId,
      serviceId,
      businessId,
      customerQuery,
      source,
      dateFrom,
      dateTo,
      sortOrder = 'newest',
      page = 1,
      limit = 50,
      customerId,
      allowedBranchIds,
      staffId,
    } = query;
    // An explicitly empty scope means the caller has no accessible branch.
    // Do not run even the maintenance query outside that empty scope.
    if (allowedBranchIds === undefined || allowedBranchIds.length > 0) {
      await this.expirePendingHolds(branchId);
    }

    const serverNow = new Date();
    const where: any = {
      deletedAt: null,
    };

    // Filter by status (map Vietnamese status to BookingStatus enum)
    if (status && status !== 'Tất cả') {
      const statusMap: Record<string, string> = {
        'Mới': 'PENDING',
        'Đã xác nhận': 'CONFIRMED',
        'Đang thực hiện': 'IN_PROGRESS',
        'Hoàn thành': 'COMPLETED',
        'Đã huỷ': 'CANCELLED',
        'No-show': 'NO_SHOW',
        'Đã từ chối': 'REJECTED',
        'Đã hết hạn': 'EXPIRED',
      };
      const bookingStatuses = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'];
      if (bookingStatuses.includes(status)) where.status = status;
      else if (status === 'unfinished') {
        where.status = { in: ['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'] };
        where.NOT = attendedHistoryWhere(serverNow, this.prisma.booking.fields);
      }
      else if (statusMap[status]) where.status = statusMap[status];
    }

    // Filter by branch
    if (branchId) {
      where.branchId = branchId;
    } else if (allowedBranchIds) {
      where.branchId = { in: allowedBranchIds };
    }

    // Filter by customer (customer self-view)
    if (customerId) {
      where.customerId = customerId;
    }

    if (businessId) {
      where.AND = [...(where.AND ?? []), { branch: { businessId } }];
    }

    // Filter by service category
    if (categoryId) {
      where.AND = [...(where.AND ?? []), { bookingServices: { some: { service: { categoryId } } } }];
    }
    // Canonical groups belong to the business catalog, not ServiceCategory.
    // Keep historical/inactive offerings visible and resolve merged mappings
    // using the same one-hop replacement as the public catalog search.
    if (canonicalServiceId) {
      where.AND = [...(where.AND ?? []), { bookingServices: { some: {
        ...(serviceId ? { serviceId } : {}),
        service: { businessService: { canonicalService: { OR: [
          { id: canonicalServiceId, status: 'ACTIVE', replacementCanonicalId: null },
          { replacement: { id: canonicalServiceId, status: 'ACTIVE' } },
        ] } } },
      } } }];
    }
    if (serviceId && !canonicalServiceId) {
      where.AND = [...(where.AND ?? []), { bookingServices: { some: { serviceId } } }];
    }
    if (staffId) {
      where.AND = [
        ...(where.AND ?? []),
        { bookingServices: { some: { staffId } } },
      ];
    }
    if (source) where.source = source;

    if (customerQuery) {
      where.AND = [
        ...(where.AND ?? []),
        {
          customer: {
            user: {
              OR: [
                { fullName: { contains: customerQuery, mode: 'insensitive' } },
                { email: { contains: customerQuery, mode: 'insensitive' } },
                { phone: { contains: customerQuery, mode: 'insensitive' } },
              ],
            },
          },
        },
      ];
    }

    // Filter by date range
    if (dateFrom || dateTo) {
      where.appointmentDate = {};
      if (dateFrom) where.appointmentDate.gte = new Date(dateFrom);
      if (dateTo) where.appointmentDate.lte = new Date(dateTo);
    }

    // Search by booking code or customer name
    if (search) {
      where.OR = [
        { bookingCode: { contains: search, mode: 'insensitive' } },
        {
          customer: {
            user: {
              fullName: { contains: search, mode: 'insensitive' },
            },
          },
        },
      ];
    }

    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: {
          customer: {
            include: {
              user: {
                select: { id: true, fullName: true, email: true, phone: true },
              },
            },
          },
          branch: {
            include: {
              business: { select: { id: true, name: true } },
            },
          },
          bookingServices: {
            include: {
              ...BOOKING_TIMING_AUDIT_INCLUDE,
              service: {
                include: {
                  category: { select: { id: true, name: true } },
                },
              },
              staff: {
                include: {
                  user: { select: { fullName: true } },
                },
              },
            },
          },
          payments: true,
        },
        orderBy: sortOrder === 'appointment'
          ? [{ appointmentDate: 'asc' }, { appointmentStartTime: 'asc' }, { id: 'asc' }]
          : { createdAt: sortOrder === 'newest' ? 'desc' : 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.booking.count({ where }),
    ]);

    // Map status enum to Vietnamese label
    const statusLabelMap: Record<string, string> = {
      PENDING: 'Mới',
      CONFIRMED: 'Đã xác nhận',
      CHECKED_IN: 'Khách đã đến',
      IN_PROGRESS: 'Đang thực hiện',
      COMPLETED: 'Hoàn thành',
      CANCELLED: 'Đã huỷ',
      NO_SHOW: 'No-show',
    };

    const data = bookings.map((b) => ({
      serverNow,
      ...bookingAttendance(b, serverNow),
      id: b.bookingCode,
      bookingId: b.id,
      customer_id: b.customer?.user?.id,
      customer_name: b.customer?.user?.fullName || 'N/A',
      customer_phone: b.customer?.user?.phone || '',
      salon_id: b.branch?.business?.id,
      branchId: b.branchId,
      salon_name: b.branch?.business?.name || b.branch?.name || 'N/A',
      branch_name: b.branch?.name,
      service_category:
        b.bookingServices?.[0]?.service?.category?.name || 'N/A',
      services: b.bookingServices?.filter((bs) => !staffId || bs.staffId === staffId).map((bs) => ({
        ...bookingItemActualTiming(bs),
        bookingServiceId: bs.id,
        id: bs.serviceId,
        status: bs.status,
        revision: bs.revision,
        itemStartAt: bs.itemStartAt,
        itemEndAt: bs.itemEndAt,
        staffId: bs.staffId,
        name: bs.service?.name,
        price: bs.priceAtBooking,
        duration: bs.durationMinutes,
        staff: bs.staff?.user?.fullName || bs.staff?.fullName || null,
      })),
      appointment_time: b.appointmentDate,
      appointment_start: b.appointmentStartTime,
      appointment_end: b.appointmentEndTime,
      status: statusLabelMap[b.status] || b.status,
      statusEnum: b.status,
      source: b.source,
      total_amount: b.totalAmount,
      note: b.note,
      cancel_reason: b.cancelReason,
      created_at: b.createdAt,
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Lấy chi tiết lịch hẹn theo ID (đã soft-delete sẽ trả null)
   */
  async findOne(id: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: {
        customer: {
          include: {
            user: {
              select: { id: true, fullName: true, email: true, phone: true },
            },
          },
        },
        branch: {
          include: {
            business: { select: { id: true, name: true } },
          },
        },
        bookingServices: {
          include: {
            ...BOOKING_TIMING_AUDIT_INCLUDE,
            service: {
              include: { category: true },
            },
            staff: {
              select: {
                id: true,
                fullName: true,
                position: true,
                bio: true,
                user: {
                  select: { id: true, fullName: true, avatarMediaId: true },
                },
              },
            },
          },
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
        },
        changeRequests: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, requestType: true, status: true, reason: true, reviewNote: true, createdAt: true, expiresAt: true,
            violationEvent: { select: { kind: true, occurredAt: true, voidedAt: true } } },
        },
        payments: true,
        review: true,
      },
    });

    if (!booking) {
      throw new NotFoundException('Không tìm thấy lịch hẹn');
    }
    const interval = toBookingInterval(
      booking.appointmentDate,
      booking.appointmentStartTime,
      booking.appointmentEndTime,
    );
    const candidateByStatus: Record<string, string | undefined> = {
      CONFIRMED: 'CHECKED_IN',
      CHECKED_IN: 'IN_PROGRESS',
      IN_PROGRESS: 'COMPLETED',
    };
    const candidate = candidateByStatus[booking.status];
    const violationSummary = await bookingViolationSummary(this.prisma, booking.customerId, booking.branch.businessId);
    return {
      ...withBookingTiming(booking),
      violationSummary,
      transitionAvailability: candidate
        ? {
            [candidate]: evaluateTimeAllowedForStatusTransition({
              fromStatus: booking.status,
              toStatus: candidate,
              appointmentStartTime: interval.start,
              appointmentEndTime: interval.end,
            }),
          }
        : {},
    };
  }

  /**
   * Cập nhật trạng thái lịch hẹn — có state-machine guard + salon policy + audit + fan-out.
   *
   * Notification fan-out (đã chốt trong review nghiệp vụ):
   *  - Status thay đổi → NOTI đến customer_id của booking (KHÔNG PHẢI account salon).
   *  - CONFIRM/REJECT/DONE → đồng thời email cho khách.
   *  - CANCELLED do salon (changedByType = SALON) → đặc biệt, vì ảnh hưởng uy tín salon.
   *  - Admin ép FORCE_CANCEL → audit + notify cả 2 bên.
   */
  async updateStatus(
    id: string,
    newStatus: string,
    changedBy?: string,
    note?: string,
    changedByType: 'CUSTOMER' | 'SALON' | 'ADMIN' | 'SYSTEM' = 'SALON',
    actorRoles: string[] = [],
    noShowConfirmed = false,
    mobileOwnerV1 = false,
  ) {
    const statusMap: Record<string, string> = {
      'Mới': 'PENDING',
      'Đã xác nhận': 'CONFIRMED',
      'Đang thực hiện': 'IN_PROGRESS',
      'Hoàn thành': 'COMPLETED',
      'Đã huỷ': 'CANCELLED',
      'No-show': 'NO_SHOW',
      'Đã từ chối': 'REJECTED',
      'Đã hết hạn': 'EXPIRED',
    };
    const mappedStatus = statusMap[newStatus] || newStatus;

    const existing = await this.prisma.booking.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        appointmentDate: true,
        appointmentStartTime: true,
        appointmentEndTime: true,
        pendingExpiresAt: true,
        totalAmount: true,
        finalAmount: true,
        voucherId: true,
        bookingServices: {
          select: { comboId: true, status: true },
        },
        paymentTransactions: {
          select: { amount: true, status: true },
        },
        payments: {
          select: {
            amount: true,
            status: true,
            transactions: { select: { id: true } },
            refundRequests: {
              where: { status: 'REFUNDED' },
              select: { amount: true },
            },
          },
        },
        branch: { select: { businessId: true } },
      },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy lịch hẹn');
    if (mappedStatus === 'CONFIRMED') assertPendingHoldAllowsScheduling(existing);
    this.assertMutableScheduleStatus(existing.status);

    if (
      mappedStatus === 'COMPLETED' &&
      existing.bookingServices.some((item) => !['COMPLETED', 'SKIPPED', 'CANCELLED'].includes(item.status))
    ) {
      throw new ConflictException('Chỉ có thể hoàn thành lịch khi mọi dịch vụ đã hoàn thành, bỏ qua hoặc hủy');
    }

    if (
      mappedStatus === 'COMPLETED' &&
      ('paymentTransactions' in existing || 'payments' in existing)
    ) {
      const verified = (existing.paymentTransactions ?? [])
        .filter((item) => item.status === 'VERIFIED')
        .reduce((sum, item) => sum + Number(item.amount), 0);
      const reversed = (existing.paymentTransactions ?? [])
        .filter((item) => item.status === 'REVERSED')
        .reduce((sum, item) => sum + Math.abs(Number(item.amount)), 0);
      const legacy = (existing.payments ?? [])
        .filter((item) =>
          item.transactions.length === 0 &&
          ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(item.status),
        )
        .reduce((sum, item) => sum + Number(item.amount), 0);
      const refunded = (existing.payments ?? [])
        .filter((item) => item.transactions.length === 0)
        .flatMap((item) => item.refundRequests)
        .reduce((sum, item) => sum + Number(item.amount), 0);
      const required = Number(existing.finalAmount ?? existing.totalAmount);
      if (verified - reversed + legacy - refunded < required) {
        throw new ConflictException(
          'Dịch vụ tiêu chuẩn chỉ được hoàn thành khi số dư thanh toán đã đủ',
        );
      }
    }

    assertStatusTransition(existing.status, mappedStatus);
    assertActorStatusTransition(actorRoles, existing.status, mappedStatus);
    if (mappedStatus === 'NO_SHOW' && (!changedBy || changedByType !== 'SALON' || noShowConfirmed !== true)) {
      throw new BadRequestException({
        code: 'NO_SHOW_CONFIRMATION_REQUIRED',
        message: 'Cần xác nhận khách chưa đến và chưa báo hủy hoặc báo trễ cho cơ sở',
      });
    }
    const interval = toBookingInterval(
      existing.appointmentDate,
      existing.appointmentStartTime,
      existing.appointmentEndTime,
    );
    assertTimeAllowedForStatusTransition({
      fromStatus: existing.status,
      toStatus: mappedStatus,
      appointmentStartTime: interval.start,
      appointmentEndTime: interval.end,
    });

    // Cancel policy cấp salon. Phí hủy/no-show đã được tắt; chỉ còn
    // kiểm soát thời hạn hủy và ghi nhận lý do.
    if (mappedStatus === 'CANCELLED') {
      if (changedByType === 'CUSTOMER' || actorRoles.includes('CUSTOMER')) {
        assertCustomerDirectCancellation(interval.start);
      }
      const platformPolicy = await this.platformSettings.getEffective();
      const policyDecision = await resolveCancellationPolicy(
        this.prisma,
        existing.branch.businessId,
        Number(existing.totalAmount),
        combineAppointmentDateTime(
          existing.appointmentDate,
          existing.appointmentStartTime,
        ),
        new Date(),
        platformPolicy.freeCancellationHours,
      );
      if (policyDecision.policy === 'too_late') {
        throw new BadRequestException(
          policyDecision.notes ??
            'Không thể huỷ lịch sau giờ hẹn. Vui lòng liên hệ cơ sở.',
        );
      }
      if (policyDecision.policy === 'warn_late_cancel') {
        note = `[Cảnh báo: ${policyDecision.notes ?? 'huỷ sát giờ'}] ${note ?? ''}`.trim();
      }
    }

    const updatedBooking = await withSerializableTransaction(
      this.prisma,
      async (tx) => {
        if (mappedStatus === 'CONFIRMED') {
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;
          const locked = await tx.booking.findUnique({
            where: { id },
            select: { status: true, deletedAt: true, pendingExpiresAt: true, bookingServices: { select: { status: true } } },
          });
          if (!locked || locked.deletedAt || locked.status !== existing.status) {
            throw new ConflictException('Lịch hẹn vừa thay đổi, vui lòng tải lại và thử lại');
          }
          assertPendingHoldAllowsScheduling(locked);
        }
        if (mobileOwnerV1 && ['CANCELLED', 'REJECTED'].includes(mappedStatus)) {
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;
          await assertMobileOwnerWithoutFinance(tx, id);
        }
        if (mappedStatus === 'NO_SHOW') {
          // Serialize with cancellation requests, check-in and rescheduling.
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;
          const locked = await tx.booking.findUnique({
            where: { id },
            select: {
              status: true, deletedAt: true, appointmentDate: true,
              customerId: true, branch: { select: { businessId: true } },
              appointmentStartTime: true, appointmentEndTime: true,
              bookingServices: { select: { status: true } },
            },
          });
          if (!locked || locked.deletedAt || locked.status !== existing.status) {
            throw new ConflictException('Lịch hẹn vừa thay đổi, vui lòng tải lại và thử lại');
          }
          const lockedInterval = toBookingInterval(locked.appointmentDate, locked.appointmentStartTime, locked.appointmentEndTime);
          assertTimeAllowedForStatusTransition({
            fromStatus: locked.status, toStatus: 'NO_SHOW',
            appointmentStartTime: lockedInterval.start, appointmentEndTime: lockedInterval.end,
          });
          const cancellationRequest = await tx.appointmentChangeRequest.findFirst({
            where: { bookingId: id, requestType: 'CANCEL', OR: [
              { violationEvent: { is: null } },
              { violationEvent: { is: { voidedAt: null } } },
            ] }, select: { id: true },
          });
          if (cancellationRequest) {
            throw new ConflictException({ code: 'NO_SHOW_CANCELLATION_REPORTED',
              message: 'Khách đã gửi yêu cầu hủy; không được ghi nhận là khách không báo và không đến' });
          }
          const arrival = await tx.bookingStatusHistory.findFirst({
            where: { bookingId: id, status: { in: ['CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'] } },
            select: { id: true },
          });
          if (arrival || locked.bookingServices.some((item) => ['IN_PROGRESS', 'COMPLETED'].includes(item.status))) {
            throw new ConflictException('Lịch đã có bằng chứng khách đến hoặc sử dụng dịch vụ; không thể đánh dấu không đến');
          }
          // Mandatory evidence is atomic with the status; do not use best-effort logging.
          await tx.auditLog.create({ data: {
            userId: changedBy, action: 'STATUS_CHANGE', entityType: 'Booking', entityId: id,
            oldData: { status: locked.status },
            newData: { status: 'NO_SHOW', noShowConfirmed: true, policyVersion: '2026-09-17',
              appointmentStartAt: lockedInterval.start.toISOString(), graceMinutes: 15,
              confirmedAt: new Date().toISOString(), noCancellationRequest: true },
            reason: note || 'Cơ sở xác nhận khách chưa đến và chưa báo hủy hoặc báo trễ',
          } });
          await recordBookingViolation(tx, {
            bookingId: id, customerId: locked.customerId, businessId: locked.branch.businessId,
            kind: 'NO_SHOW', occurredAt: new Date(), appointmentStartAt: lockedInterval.start,
            recordedById: changedBy!,
          });
        }
        // Re-read after locking: a concurrent reschedule must not let a
        // previously eligible cancellation bypass the four-hour cutoff.
        if (mappedStatus === 'CANCELLED' && (changedByType === 'CUSTOMER' || actorRoles.includes('CUSTOMER'))) {
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;
          const locked = await tx.booking.findUnique({
            where: { id },
            select: { status: true, appointmentDate: true, appointmentStartTime: true },
          });
          if (!locked || locked.status !== existing.status) {
            throw new ConflictException('Lịch hẹn vừa thay đổi, vui lòng tải lại và thử lại');
          }
          assertCustomerDirectCancellation(combineAppointmentDateTime(locked.appointmentDate, locked.appointmentStartTime));
        }
        // Compare-and-set inside SERIALIZABLE prevents two concurrent
        // transitions from both committing from the same stale status.
        const claimed = await tx.booking.updateMany({
          where: { id, status: existing.status },
          data: {
            status: mappedStatus as any,
            ...(mappedStatus !== 'PENDING' ? { pendingExpiresAt: null } : {}),
            ...(mappedStatus === 'CANCELLED'
              ? {
                  cancelledAt: new Date(),
                  cancelledBy: changedBy,
                  cancelledByType: changedByType,
                  cancelReason: note,
                  // Clear any legacy fee snapshot; cancellation fees are retired.
                  cancellationFeeAmount: null,
                }
              : {}),
          },
        });
        if (claimed.count !== 1) {
          throw new ConflictException(
            'Trạng thái lịch hẹn vừa thay đổi, vui lòng tải lại và thử lại',
          );
        }

        if (CANCELLED_BOOKING_OUTCOMES.includes(mappedStatus)) {
          await cancelUnfinishedBookingItems(tx, id);
        }

        const updated = await tx.booking.findUnique({
          where: { id },
          include: {
            customer: { include: { user: { select: { id: true, fullName: true, email: true, phone: true, avatarMediaId: true } } } },
            branch: { include: { business: true } },
            bookingServices: { include: { service: true } },
          },
        });
        if (!updated) {
          throw new NotFoundException('Không tìm thấy lịch hẹn');
        }

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: id,
            status: mappedStatus as any,
            changedBy,
            note,
          },
        });

        if (mappedStatus === 'CONFIRMED') {
          const appliedAt = new Date();
          await tx.voucherRedemption.updateMany({
            where: { bookingId: id, status: 'RESERVED' },
            data: { status: 'APPLIED', appliedAt },
          });
          await tx.promotionRedemption.updateMany({
            where: { bookingId: id, status: 'RESERVED' },
            data: { status: 'APPLIED', appliedAt },
          });
          await tx.priceAdjustment.updateMany({
            where: { bookingId: id, status: 'RESERVED' },
            data: { status: 'APPLIED', appliedAt },
          });
        }

        if (['CANCELLED', 'REJECTED', 'EXPIRED'].includes(mappedStatus)) {
          await this.releaseBookingBenefits(
            tx,
            id,
            existing.voucherId,
            existing.bookingServices[0]?.comboId ?? null,
          );
          await this.payments?.redeemPackageEntitlements(id, 'CANCELLED', tx);
        }

        if (mappedStatus === 'COMPLETED') {
          await this.payments?.redeemPackageEntitlements(id, 'COMPLETED', tx);
        }
        if (mappedStatus === 'CHECKED_IN') {
          // The counter's real arrival confirmation consumes a reserved package
          // session. It does not complete services or create a payment.
          await this.payments?.redeemPackageEntitlements(id, 'CHECKED_IN', tx);
          await this.payments?.ensurePlatformFee(tx, id);
        }

        return updated;
      },
      {
        conflictMessage:
          'Trạng thái lịch hẹn vừa thay đổi, vui lòng tải lại và thử lại',
      },
    );

    // Email + fan-out notification đến customer của booking (không phải account salon)
    const customerEmail = updatedBooking.customer?.user?.email;
    const details = {
      customerName: updatedBooking.customer?.user?.fullName || 'Khách hàng',
      time: updatedBooking.appointmentDate
        ? updatedBooking.appointmentDate.toLocaleString('vi-VN')
        : 'N/A',
      salonName:
        updatedBooking.branch?.business?.name ||
        updatedBooking.branch?.name ||
        'N/A',
      serviceName:
        updatedBooking.bookingServices?.[0]?.service?.name || 'Dịch vụ',
    };

    try {
      if (customerEmail) {
        if (mappedStatus === 'CONFIRMED') {
          await this.mailService.sendBookingConfirmation(
            customerEmail,
            updatedBooking.bookingCode,
            details,
          );
        } else if (mappedStatus === 'CANCELLED') {
          await this.mailService.sendBookingCancellation(
            customerEmail,
            updatedBooking.bookingCode,
            details,
            note || 'Hệ thống huỷ',
          );
        } else if (mappedStatus === 'COMPLETED') {
          await this.mailService.sendBookingConfirmation(
            customerEmail,
            updatedBooking.bookingCode,
            details,
          );
        }
      }
    } catch {
      this.remediationLogger.warn(`Email delivery delayed for committed booking ${id}`);
    }

    // In-app notification — gửi đến customer của booking
    const notifTitleByStatus: Record<string, string> = {
      CONFIRMED: 'Lịch hẹn đã được xác nhận',
      COMPLETED: 'Dịch vụ đã hoàn thành — vui lòng đánh giá',
      CANCELLED: 'Lịch hẹn đã bị huỷ',
      IN_PROGRESS: 'Dịch vụ đang thực hiện',
      NO_SHOW: 'Bạn đã không đến — vui lòng liên hệ cơ sở',
      REJECTED: 'Lịch hẹn đã bị từ chối',
      EXPIRED: 'Lịch hẹn đã hết thời gian giữ chỗ',
    };
    const notifTypeByStatus: Record<string, any> = {
      CONFIRMED: 'BOOKING_CONFIRMED',
      COMPLETED: 'BOOKING_COMPLETED',
      CANCELLED: 'BOOKING_CANCELLED',
      IN_PROGRESS: 'BOOKING_REMINDER',
      NO_SHOW: 'BOOKING_CANCELLED',
      REJECTED: 'BOOKING_CANCELLED',
      EXPIRED: 'BOOKING_CANCELLED',
    };
    if (notifTitleByStatus[mappedStatus]) {
      try {
        await notifyBookingBothParties(
          this.prisma,
          id,
          notifTypeByStatus[mappedStatus],
          notifTitleByStatus[mappedStatus],
          note ? `${details.serviceName} — ${note}` : details.serviceName,
        );
      } catch {
        this.remediationLogger.warn(`Notification delivery delayed for committed booking ${id}`);
      }
    }

    // Audit: chỉ ghi khi admin ép (FORCE_CANCEL); còn lại status_history đã đủ.
    if (changedByType === 'ADMIN' && mappedStatus === 'CANCELLED') {
      await auditLog(this.prisma, {
        userId: changedBy ?? null,
        action: 'FORCE_CANCEL',
        entityType: 'Booking',
        entityId: id,
        oldData: { status: existing.status },
        newData: { status: mappedStatus },
        reason: note,
      });
    }

    await emitCommittedBookingUpdate(this.schedulerGateway, updatedBooking);
    if (mappedStatus === 'COMPLETED' && this.payments) {
      await this.prisma.$transaction((tx) => this.payments!.ensurePlatformFee(tx, id));
    }
    return updatedBooking;
  }

  /**
   * Tạo lịch hẹn mới — có validation đầy đủ + transaction lock chống race condition.
   *
   * Flow:
   *  1. Validate services tồn tại + thuộc branch
   *  2. Snapshot giá + duration vào BookingService (KHÔNG tham chiếu sống đến services.price)
   *  3. Validate appointmentDate ở tương lai
   *  4. Nếu có voucherCode → áp voucher (verify ownership)
   *  5. Validate staff (nếu có) — ACTIVE + làm được service + trong giờ làm
   *  6. Wrap trong $transaction với isolationSerializable — 2 khách cùng đặt
   *     1 nhân viên cùng giờ sẽ có 1 transaction fail với P2002/P2034.
   *  7. Ghi status_history row đầu tiên (changed_by = customerId)
   *  8. Notification fan-out đến salon members (có booking mới cần xác nhận)
   */
  async create(data: {
    customerId: string;
    branchId: string;
    serviceIds?: string[];
    variantSelections?: Record<string, string>;
    comboId?: string;
    recurringPlanId?: string;
    violationAcknowledged?: boolean;
    appointmentDate: string;
    note?: string;
    createdBy?: string;
    staffId?: string;
    voucherCode?: string;
    guestContact?: { fullName: string; phone?: string | null; email?: string | null };
    source?: 'ONLINE_WEB' | 'ONLINE_APP' | 'WALK_IN' | 'PHONE' | 'STAFF_CREATED' | 'ADMIN_CREATED';
    controlledOverbooking?: boolean;
    overbookingReason?: string;
  }, leadContext?: BookingLeadContext, walkInCustomer?: { customerId: string; userId: string; fullName: string }) {
    if (walkInCustomer && (!leadContext?.authorizedCounter || !data.createdBy || walkInCustomer.customerId !== data.customerId || !walkInCustomer.fullName.trim())) {
      throw new BadRequestException('Khách tại quầy phải được cấp từ ngữ cảnh vận hành đã xác minh.');
    }
    await this.expirePendingHolds(data.branchId);
    const statusChangedBy = data.createdBy ?? (await this.prisma.customerProfile.findUnique({
      where: { id: data.customerId },
      select: { userId: true },
    }))?.userId;
    if (!statusChangedBy) {
      throw new BadRequestException('Không tìm thấy tài khoản khách hàng');
    }
    // 1. Resolve dịch vụ hoặc combo trong cùng chi nhánh.
    const now = new Date();
    const combo = data.comboId
      ? await this.prisma.combo.findFirst({
          where: { id: data.comboId, branchId: data.branchId, status: 'ACTIVE', deletedAt: null },
          include: { comboServices: { orderBy: { sortOrder: 'asc' } } },
        })
      : null;
    if (data.comboId && (!combo || (combo.validFrom && combo.validFrom > now) || (combo.validTo && combo.validTo < now))) {
      throw new BadRequestException('Combo không tồn tại hoặc chưa trong thời gian áp dụng');
    }
    if (combo?.maxUsage !== null && combo?.maxUsage !== undefined && combo.usedCount >= combo.maxUsage) {
      throw new ConflictException('Combo đã hết lượt sử dụng');
    }
    const quantities = new Map<string, number>();
    if (combo) {
      for (const item of combo.comboServices) quantities.set(item.serviceId, item.quantity);
    } else {
      for (const serviceId of data.serviceIds ?? []) quantities.set(serviceId, 1);
    }
    const resolvedServiceIds = [...quantities.keys()];
    if (resolvedServiceIds.length === 0) throw new BadRequestException('Phải chọn ít nhất một dịch vụ hoặc combo');
    const services = await this.prisma.branchServiceOffering.findMany({
      where: {
        id: { in: resolvedServiceIds },
        branchId: data.branchId,
        status: 'ACTIVE',
        bookable: true,
        deletedAt: null,
      },
      include: {
        businessService: { select: { canonicalServiceId: true } },
      },
    });
    if (services.length === 0) {
      throw new BadRequestException('Không tìm thấy dịch vụ nào hợp lệ');
    }
    if (services.length !== resolvedServiceIds.length) {
      const found = new Set(services.map((s) => s.id));
      const missing = resolvedServiceIds.filter((id) => !found.has(id));
      throw new BadRequestException(
        `Dịch vụ không tồn tại: ${missing.join(', ')}`,
      );
    }
    if (combo && combo.comboServices.length < 2) {
      throw new BadRequestException('Combo phải có ít nhất hai dịch vụ');
    }

    const servicesById = new Map(services.map((service) => [service.id, service]));
    const selectedVariantIds = Object.values(data.variantSelections ?? {});
    const selectedVariants = selectedVariantIds.length
      ? await this.prisma.serviceVariant.findMany({
          where: { id: { in: selectedVariantIds }, status: 'ACTIVE', deletedAt: null },
        })
      : [];
    if (selectedVariants.length !== new Set(selectedVariantIds).size) {
      throw new BadRequestException('Biến thể dịch vụ không hợp lệ');
    }
    const variantsByService = new Map(selectedVariants.map((variant) => [variant.serviceId, variant]));
    const dependencies = await this.prisma.serviceDependency.findMany({
      where: { serviceId: { in: resolvedServiceIds }, dependencyType: { in: ['REQUIRED', 'INCOMPATIBLE'] } },
    });
    for (const dependency of dependencies) {
      const included = resolvedServiceIds.includes(dependency.requiredServiceId);
      if (dependency.dependencyType === 'REQUIRED' && !included) {
        throw new BadRequestException('Lựa chọn dịch vụ còn thiếu dịch vụ bắt buộc đi kèm');
      }
      if (dependency.dependencyType === 'INCOMPATIBLE' && included) {
        throw new BadRequestException('Hai dịch vụ đã chọn không thể thực hiện trong cùng một lịch');
      }
    }
    const customerIdentity = selectedVariants.some((variant) => variant.eligibilityRules)
      ? await this.prisma.customerProfile.findUnique({
          where: { id: data.customerId },
          select: { user: { select: { gender: true, dateOfBirth: true } } },
        })
      : null;
    for (const [serviceId, variantId] of Object.entries(data.variantSelections ?? {})) {
      const variant = variantsByService.get(serviceId);
      if (!servicesById.has(serviceId) || !variant || variant.id !== variantId) {
        throw new BadRequestException('Biến thể không thuộc dịch vụ đã chọn');
      }
      if (variant.priceType === 'QUOTE' && ['ONLINE_WEB', 'ONLINE_APP'].includes(data.source ?? 'ONLINE_WEB')) {
        throw new ConflictException('Dịch vụ cần báo giá trước khi đặt trực tuyến');
      }
      const eligibility = (variant.eligibilityRules && typeof variant.eligibilityRules === 'object'
        ? variant.eligibilityRules
        : {}) as Record<string, unknown>;
      const allowedGenders = Array.isArray(eligibility.allowedGenders) ? eligibility.allowedGenders.map(String) : [];
      if (allowedGenders.length && (!customerIdentity?.user.gender || !allowedGenders.includes(customerIdentity.user.gender))) {
        throw new ConflictException('Thông tin giới tính hiện tại không đáp ứng điều kiện của biến thể dịch vụ');
      }
      if (eligibility.minAge !== undefined || eligibility.maxAge !== undefined) {
        const birthday = customerIdentity?.user.dateOfBirth;
        if (!birthday) throw new ConflictException('Vui lòng cập nhật ngày sinh để kiểm tra điều kiện độ tuổi');
        const age = Math.floor((Date.now() - birthday.getTime()) / 31_556_952_000);
        if (eligibility.minAge !== undefined && age < Number(eligibility.minAge)) throw new ConflictException('Khách hàng chưa đủ độ tuổi cho dịch vụ');
        if (eligibility.maxAge !== undefined && age > Number(eligibility.maxAge)) throw new ConflictException('Khách hàng vượt độ tuổi áp dụng của dịch vụ');
      }
    }
    const plannedItems = combo
      ? combo.comboServices.flatMap((item) =>
          Array.from({ length: item.quantity }, (_, quantityIndex) => ({
            service: servicesById.get(item.serviceId)!,
            variant: variantsByService.get(item.serviceId) ?? null,
            transitionMinutes: quantityIndex === item.quantity - 1 ? item.transitionMinutes : 0,
            sortOrder: item.sortOrder + quantityIndex / Math.max(1, item.quantity),
            priceSnapshot: Number(variantsByService.get(item.serviceId)?.price ?? item.priceSnapshot),
          })),
        )
      : resolvedServiceIds.map((serviceId, index) => ({
          service: servicesById.get(serviceId)!,
          variant: variantsByService.get(serviceId) ?? null,
          transitionMinutes: 0,
          sortOrder: index,
          priceSnapshot: Number(variantsByService.get(serviceId)?.price ?? servicesById.get(serviceId)!.price),
        }));

    // 2. Tính duration + validate
    const totalDuration = plannedItems.reduce(
      (sum, item) => sum + Number(item.variant?.bufferBeforeMinutes ?? 0) +
        Number(item.variant?.durationMinutes ?? item.service.durationMinutes ?? 0) +
        Number(item.variant?.bufferAfterMinutes ?? 0) + item.transitionMinutes,
      0,
    );
    assertValidDuration(totalDuration);

    // 3. Validate thời gian
    const appointmentStartTime = new Date(data.appointmentDate);
    if (isNaN(appointmentStartTime.getTime())) {
      throw new BadRequestException('appointmentDate không hợp lệ');
    }
    assertFutureAppointment(appointmentStartTime);
    const bookingPolicy = await this.platformSettings.getEffective();
    const configuredBookingPolicy = await this.platformSettings.getConfigured();
    assertBookingAdvance(appointmentStartTime, bookingPolicy, data.source, leadContext);
    const appointmentEndTime = new Date(
      appointmentStartTime.getTime() + totalDuration * 60000,
    );
    if (!sameAppointmentDate(appointmentStartTime, appointmentEndTime)) {
      throw new BadRequestException('Booking qua ngày chưa được hỗ trợ');
    }
    const storedAppointment = normalizeAppointmentForStorage(
      appointmentStartTime,
      appointmentEndTime,
    );
    let timelineCursor = appointmentStartTime.getTime();
    const timeline = plannedItems.map((item, index) => {
      timelineCursor += Number(item.variant?.bufferBeforeMinutes ?? 0) * 60_000;
      const itemStartAt = new Date(timelineCursor);
      const itemDuration = Number(item.variant?.durationMinutes ?? item.service.durationMinutes);
      const itemEndAt = new Date(itemStartAt.getTime() + itemDuration * 60_000);
      timelineCursor = itemEndAt.getTime() +
        (Number(item.variant?.bufferAfterMinutes ?? 0) + item.transitionMinutes) * 60_000;
      return { ...item, sortOrder: index, itemStartAt, itemEndAt };
    });

    const servicePriceRules = await this.prisma.servicePriceRule.findMany({
      where: {
        serviceId: { in: resolvedServiceIds },
        active: true,
        OR: [{ validFrom: null }, { validFrom: { lte: appointmentStartTime } }],
        AND: [{ OR: [{ validTo: null }, { validTo: { gte: appointmentStartTime } }] }],
      },
      orderBy: { priority: 'asc' },
    });
    for (const item of timeline) {
      const priced = applyServicePriceRules({
        basePrice: item.priceSnapshot,
        at: item.itemStartAt,
        variantId: item.variant?.id,
        staffId: data.staffId,
        rules: servicePriceRules.filter((rule) => rule.serviceId === item.service.id),
      });
      item.priceSnapshot = priced.amount;
      (item as typeof item & { appliedPriceRules: Array<Record<string, unknown>> }).appliedPriceRules = priced.applied;
    }

    const branch = await this.prisma.branch.findFirst({
      where: {
        id: data.branchId, status: 'ACTIVE', deletedAt: null,
        business: { status: { in: ['APPROVED', 'ACTIVE'] }, bookingRestrictedAt: null, deletedAt: null },
      },
      select: {
        id: true,
        businessId: true,
        bookingConfirmationMode: true,
        staffAssignmentMode: true,
        pendingHoldMinutes: true,
        ...BOOKING_BRANCH_POLICY_SELECT,
      },
    });
    if (!branch) throw new BadRequestException('Chi nhánh không hoạt động');
    const branchPolicy = bookingPolicyFromBranch(branch);

    // Channel switches are business rules, not just onboarding preferences.
    // Enforce them here so direct API calls and every caller of the booking
    // service follow the same policy. Online customer bookings are unaffected;
    // legacy records remain untouched because this check only runs on create.
    const source = data.source ?? 'ONLINE_WEB';
    assertBookingChannelAllowed(source, branchPolicy);
    const overbookingRequested = data.controlledOverbooking === true;
    if (overbookingRequested && data.staffId) {
      throw new BadRequestException('Overbooking không được dùng để bỏ qua xung đột cứng của nhân viên đã chọn');
    }
    if (overbookingRequested && (!branchPolicy?.overbookingEnabled || (branchPolicy.maxOverbookedSlots ?? 0) < 1)) {
      throw new ConflictException('Chi nhánh chưa bật chính sách overbooking có kiểm soát');
    }
    if (overbookingRequested && !data.overbookingReason?.trim()) {
      throw new BadRequestException('Overbooking bắt buộc phải có lý do');
    }
    const [closedHoliday, specialOpening] = await Promise.all([
      this.prisma.branchHoliday.findFirst({
        where: {
          branchId: data.branchId,
          date: storedAppointment.appointmentDate,
          isClosed: true,
        },
        select: { id: true },
      }),
      this.prisma.specialWorkingDay.findFirst({
        where: { branchId: data.branchId, date: storedAppointment.appointmentDate },
        select: { id: true },
      }),
    ]);
    if (closedHoliday && !specialOpening) {
      throw new BadRequestException('Chi nhánh đóng cửa trong ngày đã chọn');
    }

    // 4. Tính giá snapshot (KHÔNG tham chiếu services.price sau này)
    const originalSubtotal = timeline.reduce((sum, item) => sum + item.priceSnapshot, 0);
    const subtotal = combo ? Number(combo.comboPrice) : originalSubtotal;
    let allocatedSubtotal = 0;
    const pricingLineItems = timeline.map((item, index) => {
      const amount = combo
        ? (index === timeline.length - 1
            ? subtotal - allocatedSubtotal
            : Math.round(subtotal * item.priceSnapshot / (originalSubtotal || subtotal || 1)))
        : item.priceSnapshot;
      allocatedSubtotal += amount;
      return { serviceId: item.service.id, amount };
    });
    const pricingInput = {
      customerId: data.customerId,
      branchId: data.branchId,
      serviceIds: resolvedServiceIds,
      lineItems: pricingLineItems,
      comboId: data.comboId,
      subtotal,
      voucherCode: data.voucherCode,
      at: now,
    };
    const pricingQuote = walkInCustomer
      ? await this.pricingEngine.quote(pricingInput, { allocatedWalkInCustomerId: walkInCustomer.customerId })
      : await this.pricingEngine.quote(pricingInput);
    const voucherInfo = pricingQuote.voucher;
    const finalTotal = pricingQuote.finalAmount;

    // 5. Resolve every eligible candidate before entering the serializable
    // transaction. The final free candidate is selected again inside it.
    const candidateProfiles = await this.prisma.staffProfile.findMany({
      where: {
        ...(data.staffId ? { id: data.staffId } : {}),
        branchId: data.branchId,
        status: 'ACTIVE',
        deletedAt: null,
        isBookable: true,
        OR: [{ userId: null }, { user: { is: { isActive: true, deletedAt: null } } }],
      },
      include: { staffServices: { where: { serviceId: { in: resolvedServiceIds } } } },
      orderBy: { id: 'asc' },
    });
    const eligibleStaffIds: string[] = [];
    const eligibleByItem = new Map<number, string[]>();
    for (const candidate of candidateProfiles) {
      const skills = new Set(candidate.staffServices.map((item) => item.serviceId));
      if (combo?.staffAssignmentMode !== 'PER_SERVICE_PROVIDER') {
        if (!services.every((service) => skills.has(service.id))) continue;
        try {
          for (const service of services) {
            await validateStaffForService(
              this.prisma, candidate.id, service.id,
              appointmentStartTime, appointmentEndTime, data.branchId,
            );
          }
          eligibleStaffIds.push(candidate.id);
        } catch (error) {
          if (data.staffId) throw error;
        }
        continue;
      }
      for (const item of timeline) {
        if (!skills.has(item.service.id)) continue;
        try {
          await validateStaffForService(
            this.prisma, candidate.id, item.service.id,
            item.itemStartAt, item.itemEndAt, data.branchId,
          );
          eligibleByItem.set(item.sortOrder, [
            ...(eligibleByItem.get(item.sortOrder) ?? []),
            candidate.id,
          ]);
        } catch (error) {
          if (data.staffId) throw error;
        }
      }
    }
    const perServiceMode = combo?.staffAssignmentMode === 'PER_SERVICE_PROVIDER';
    const capacityMissing = (!perServiceMode && eligibleStaffIds.length === 0) ||
      (perServiceMode && timeline.some((item) => !(eligibleByItem.get(item.sortOrder)?.length)));
    const isControlledOverflow = capacityMissing && overbookingRequested;
    if (capacityMissing && !overbookingRequested) {
      throw new ConflictException(
        data.staffId
          ? 'Nhân viên này không còn khả dụng trong khung giờ đã chọn.'
          : 'Không còn nhân viên phù hợp trong khung giờ đã chọn.',
      );
    }

    // 6. Wrap trong transaction Serializable để chống race-condition double-book
    const bookingId = await withSerializableTransaction(
      this.prisma,
      async (tx) => {
        // Guest identity and booking are one atomic allocation. A conflict,
        // closed-hours rejection or transaction failure retains neither row.
        if (walkInCustomer) {
          await tx.user.create({ data: {
            id: walkInCustomer.userId,
            email: `walkin-${walkInCustomer.userId}@guest.local`, phone: null,
            fullName: walkInCustomer.fullName, passwordHash: 'WALK_IN_ACCOUNT_DISABLED', isActive: false,
            customerProfile: { create: { id: walkInCustomer.customerId, note: 'Khách tại quầy' } },
          } });
        }

        if (data.recurringPlanId) {
          await reserveRecurringOccurrence(tx, data.recurringPlanId, data.customerId, data.branchId);
        }
        if (source === 'ONLINE_WEB' || source === 'ONLINE_APP') {
          await assertCustomerSelfBookingAllowed(tx, data.customerId, branch.businessId, data.violationAcknowledged, statusChangedBy);
        }
        // Re-read inside the transaction: branch/channel settings may have
        // changed while availability and pricing were being calculated.
        const currentBranch = await tx.branch.findFirst({
          where: {
            id: data.branchId, businessId: branch.businessId, status: 'ACTIVE', deletedAt: null,
            business: { status: { in: ['APPROVED', 'ACTIVE'] }, bookingRestrictedAt: null, deletedAt: null },
          },
          select: {
            id: true,
            ...BOOKING_BRANCH_POLICY_SELECT,
          },
        });
        if (!currentBranch) throw new ConflictException('Chi nhánh hiện không nhận lịch hẹn');
        const currentBranchPolicy = bookingPolicyFromBranch(currentBranch);
        assertBookingChannelAllowed(source, currentBranchPolicy);
        // Lock the exact catalog rows that determined duration/eligibility.
        // Catalog writers take row locks on UPDATE; Serializable will abort or
        // serialize a concurrent archive instead of committing a stale slot.
        const lockedServiceIds = [...resolvedServiceIds].sort();
        await tx.$queryRaw`SELECT id FROM services WHERE id IN (${Prisma.join(lockedServiceIds)}) ORDER BY id FOR SHARE`;
        const lockedBusinessIds = [...new Set(services.map((item) => item.businessServiceId))].sort();
        await tx.$queryRaw`SELECT id FROM business_services WHERE id IN (${Prisma.join(lockedBusinessIds)}) ORDER BY id FOR SHARE`;
        const currentServices = await tx.branchServiceOffering.findMany({
          where: {
            id: { in: resolvedServiceIds }, branchId: data.branchId,
            status: 'ACTIVE', bookable: true, deletedAt: null,
            businessService: { status: 'ACTIVE', deletedAt: null, businessId: branch.businessId },
          },
          select: { id: true, durationMinutes: true, updatedAt: true },
        });
        if (currentServices.length !== resolvedServiceIds.length || currentServices.some((current) => {
          const planned = servicesById.get(current.id);
          return !planned || planned.durationMinutes !== current.durationMinutes || planned.updatedAt.getTime() !== current.updatedAt.getTime();
        })) {
          throw new ConflictException('Dịch vụ hoặc thời lượng vừa thay đổi; vui lòng chọn lại giờ');
        }
        if (selectedVariantIds.length) {
          await tx.$queryRaw`SELECT id FROM service_variants WHERE id IN (${Prisma.join([...selectedVariantIds].sort())}) ORDER BY id FOR SHARE`;
          const currentVariants = await tx.serviceVariant.findMany({
            where: { id: { in: selectedVariantIds }, status: 'ACTIVE', deletedAt: null },
            select: { id: true, durationMinutes: true, updatedAt: true },
          });
          if (currentVariants.length !== selectedVariantIds.length || currentVariants.some((current) => {
            const planned = selectedVariants.find((variant) => variant.id === current.id);
            return !planned || planned.durationMinutes !== current.durationMinutes || planned.updatedAt.getTime() !== current.updatedAt.getTime();
          })) throw new ConflictException('Biến thể dịch vụ vừa thay đổi; vui lòng chọn lại giờ');
        }
        if (overbookingRequested && (!currentBranchPolicy?.overbookingEnabled || currentBranchPolicy.maxOverbookedSlots < 1)) {
          throw new ConflictException('Chi nhánh hiện không cho phép overbooking có kiểm soát');
        }
        // Pick a concrete eligible staff and reserve that staff in the same
        // serializable transaction. PENDING is a blocking status.
        // Use a fresh clock after quote/catalog work and on every transaction retry.
        assertBookingAdvance(appointmentStartTime, bookingPolicy, source, leadContext);
        const assignedStaffIds: Array<string | null> = [];
        const reserveCandidate = async (
          candidates: string[],
          startAt: Date,
          endAt: Date,
        ) => {
          for (const candidateId of candidates) {
            const overlapping = await tx.bookingService.findFirst({
              where: {
                staffId: candidateId,
                status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
                booking: {
                  deletedAt: null,
                  status: { in: [...BLOCKING_BOOKING_STATUSES] },
                },
                OR: [
                  { status: 'IN_PROGRESS', OR: [{ itemStartAt: { lt: endAt } }, { itemStartAt: null }],
                    AND: [{ OR: [{ itemEndAt: { lt: new Date() } }, { itemEndAt: null }] }] },
                  { itemStartAt: { lt: endAt }, itemEndAt: { gt: startAt } },
                  {
                    itemStartAt: null,
                    booking: {
                      appointmentDate: storedAppointment.appointmentDate,
                      appointmentStartTime: { lt: appointmentTimeFromInstant(endAt) },
                      appointmentEndTime: { gt: appointmentTimeFromInstant(startAt) },
                    },
                  },
                ],
              },
            });
            if (!overlapping) return candidateId;
          }
          return null;
        };
        if (isControlledOverflow) {
          await tx.$queryRaw`SELECT id FROM branches WHERE id = ${data.branchId} FOR UPDATE`;
          const currentOverrides = await tx.overbookingOverride.count({
            where: {
              branchId: data.branchId,
              startAt: { lt: storedAppointment.appointmentEndTime },
              endAt: { gt: storedAppointment.appointmentStartTime },
              booking: { status: { in: [...BLOCKING_BOOKING_STATUSES] }, deletedAt: null },
            },
          });
          const policyLimit = currentBranchPolicy?.maxOverbookedSlots ?? 0;
          if (currentOverrides >= policyLimit) {
            throw new ConflictException(`Đã đạt giới hạn ${policyLimit} lịch overbooking trong khung giờ này`);
          }
          timeline.forEach((item) => { assignedStaffIds[item.sortOrder] = null; });
        } else if (perServiceMode) {
          for (const item of timeline) {
            const assigned = await reserveCandidate(
              eligibleByItem.get(item.sortOrder) ?? [],
              item.itemStartAt,
              item.itemEndAt,
            );
            if (!assigned) break;
            assignedStaffIds[item.sortOrder] = assigned;
          }
        } else {
          const assigned = await reserveCandidate(
            eligibleStaffIds,
            appointmentStartTime,
            appointmentEndTime,
          );
          if (assigned) timeline.forEach((item) => { assignedStaffIds[item.sortOrder] = assigned; });
        }
        if (!isControlledOverflow && (assignedStaffIds.length !== timeline.length || assignedStaffIds.some((id) => !id))) {
          throw new ConflictException(
            'Khung giờ này vừa được người khác đặt. Vui lòng chọn giờ khác.',
          );
        }

        // Acquire every provider lock in a stable order before the customer
        // lock. This prevents two multi-service requests from each holding a
        // different provider and both losing while trying to acquire the
        // other one. The database triggers take the same locks re-entrantly.
        const providerIds = [...new Set(
          assignedStaffIds.filter((id): id is string => Boolean(id)),
        )].sort();
        for (const providerId of providerIds) {
          const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_try_advisory_xact_lock(
              hashtext('beautybook_booking_staff_slot'),
              hashtext(${providerId})
            ) AS locked
          `;
          if (!lockRows[0]?.locked) {
            throw new ConflictException(
              'Khung giờ này đang được người khác giữ. Vui lòng thử lại.',
            );
          }
        }
        const customerLockRows = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(
            hashtext('beautybook_booking_customer_slot'),
            hashtext(${data.customerId})
          ) AS locked
        `;
        if (!customerLockRows[0]?.locked) {
          throw new ConflictException(
            'Một yêu cầu đặt lịch khác của bạn đang được xử lý. Vui lòng thử lại.',
          );
        }

        const transactionClient = tx as unknown as PrismaService;
        if (!isControlledOverflow) {
          for (const item of timeline) {
            const providerId = assignedStaffIds[item.sortOrder];
            if (!providerId) continue;
            await validateStaffForService(
              transactionClient,
              providerId,
              item.service.id,
              item.itemStartAt,
              item.itemEndAt,
              data.branchId,
            );
            await assertNoOverlap(
              transactionClient,
              providerId,
              null,
              item.itemStartAt,
              item.itemEndAt,
            );
          }
        }

        const customerOverlap = await tx.booking.findFirst({
          where: {
            customerId: data.customerId,
            deletedAt: null,
            status: { in: [...BLOCKING_BOOKING_STATUSES] },
            appointmentDate: storedAppointment.appointmentDate,
            AND: [
              { appointmentStartTime: { lt: storedAppointment.appointmentEndTime } },
              { appointmentEndTime: { gt: storedAppointment.appointmentStartTime } },
            ],
          },
        });
        if (customerOverlap) {
          throw new ConflictException(
            `Bạn đã có lịch trùng giờ (Mã: ${customerOverlap.bookingCode})`,
          );
        }

        const sequenceRows = await tx.$queryRaw<Array<{ value: bigint }>>`
          SELECT nextval('booking_code_seq') AS value
        `;
        const sequence = sequenceRows[0]?.value;
        if (sequence === undefined) {
          throw new ConflictException('Không thể cấp mã booking');
        }
        const bookingCode = `BB-${storedAppointment.appointmentDate.getUTCFullYear()}-${String(sequence).padStart(7, '0')}`;

        const initialStatus = data.source === 'WALK_IN' || branch.bookingConfirmationMode === 'AUTO_CONFIRMATION'
          ? 'CONFIRMED'
          : 'PENDING';
        const createdBase = await tx.booking.create({
          data: {
            bookingCode,
            customerId: data.customerId,
            branchId: data.branchId,
            recurringPlanId: data.recurringPlanId,
            appointmentDate: storedAppointment.appointmentDate,
            appointmentStartTime: storedAppointment.appointmentStartTime,
            appointmentEndTime: storedAppointment.appointmentEndTime,
            totalAmount: subtotal,
            ...(voucherInfo ? { voucherId: voucherInfo.voucherId } : {}),
            voucherDiscountAmount: voucherInfo?.discountAmount ?? null,
            finalAmount: finalTotal,
            status: initialStatus,
            source: data.source ?? 'ONLINE_WEB',
            pendingExpiresAt: initialStatus === 'PENDING'
              ? new Date(Date.now() + (configuredBookingPolicy.pendingHoldMinutes ?? branch.pendingHoldMinutes) * 60_000)
              : null,
            note: data.note,
            ...guestContactSnapshot(data.guestContact),
          } as any,
        });

        if (isControlledOverflow) {
          await tx.overbookingOverride.create({
            data: {
              bookingId: createdBase.id,
              branchId: data.branchId,
              actorId: statusChangedBy,
              reason: data.overbookingReason!.trim(),
              policyLimit: currentBranchPolicy!.maxOverbookedSlots,
              startAt: storedAppointment.appointmentStartTime,
              endAt: storedAppointment.appointmentEndTime,
            },
          });
          await tx.auditLog.create({
            data: {
              userId: statusChangedBy,
              action: 'CREATE',
              entityType: 'OverbookingOverride',
              entityId: createdBase.id,
              newData: {
                branchId: data.branchId,
                reason: data.overbookingReason!.trim(),
                policyLimit: currentBranchPolicy!.maxOverbookedSlots,
              },
            },
          });
        }

        await this.pricingEngine.reserve(tx, createdBase.id, {
          customerId: data.customerId,
          branchId: data.branchId,
          quote: pricingQuote,
          applied: initialStatus === 'CONFIRMED',
        });
        // Keep dependent writes sequential on the transaction client. This
        // avoids queuing concurrent pg queries while a database slot guard is
        // rejecting another request for the same staff member.
        await tx.bookingService.createMany({
          data: timeline.map((item) => ({
            bookingId: createdBase.id,
            serviceId: item.service.id,
            variantId: item.variant?.id,
            businessServiceId: item.service.businessServiceId,
            canonicalServiceId: item.service.businessService.canonicalServiceId,
            comboId: combo?.id,
            priceAtBooking: combo
              ? item.priceSnapshot / Math.max(1, originalSubtotal) * subtotal
              : item.priceSnapshot,
            durationMinutes: item.variant?.durationMinutes ?? item.service.durationMinutes,
            serviceNameSnapshot: item.variant ? `${item.service.name} — ${item.variant.name}` : item.service.name,
            sortOrder: item.sortOrder,
            status: 'SCHEDULED',
            itemStartAt: item.itemStartAt,
            itemEndAt: item.itemEndAt,
            transitionMinutes: item.transitionMinutes,
            comboVersion: combo?.version,
            staffId: assignedStaffIds[item.sortOrder],
          })),
        });
        if (this.payments) {
          await this.payments.captureBookingSnapshots(tx, {
            bookingId: createdBase.id,
            businessId: branch.businessId,
            branchId: data.branchId,
            subtotal,
            discount: pricingQuote.discountAmount,
            total: finalTotal,
            serviceIds: timeline.map((item) => item.service.id),
            items: timeline.map((item) => ({
              serviceId: item.service.id,
              serviceName: item.service.name,
              unitPrice: Number(item.priceSnapshot),
              durationMinutes: item.variant?.durationMinutes ?? item.service.durationMinutes,
              variantId: item.variant?.id ?? null,
              variantVersion: item.variant?.version ?? null,
              bufferBeforeMinutes: item.variant?.bufferBeforeMinutes ?? 0,
              bufferAfterMinutes: item.variant?.bufferAfterMinutes ?? 0,
              appliedPriceRules: (item as typeof item & { appliedPriceRules?: Array<Record<string, unknown>> }).appliedPriceRules ?? [],
              comboId: combo?.id ?? null,
              comboVersion: combo?.version ?? null,
            })),
          });
        }
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: createdBase.id,
            status: initialStatus,
            changedBy: statusChangedBy,
            note: data.voucherCode
              ? `Tạo mới (voucher: ${data.voucherCode})`
              : 'Tạo mới',
          },
        });

        // Persist delivery intent in the booking transaction. Delivery can be
        // retried independently without making a committed booking look failed.
        const recipients = await tx.userRole.findMany({
          where: {
            businessId: branch.businessId,
            user: { isActive: true, deletedAt: null },
            AND: [
              { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
              { OR: [
                { role: { code: 'BUSINESS_OWNER' }, branchId: null },
                { role: { code: 'RECEPTIONIST' }, branchId: data.branchId },
              ] },
            ],
          },
          select: { userId: true },
        });
        const recipientIds = [...new Set(recipients.map((row) => row.userId))];
        if (recipientIds.length) {
          await tx.notificationOutbox.createMany({
            data: recipientIds.map((userId) => ({
              userId,
              type: 'BOOKING_CONFIRMED',
              title: initialStatus === 'PENDING' ? 'Lịch hẹn mới cần xác nhận' : 'Lịch hẹn mới đã tự động xác nhận',
              body: `Có lịch hẹn mới ${createdBase.bookingCode}`,
              relatedBookingId: createdBase.id,
              targetType: 'BOOKING',
              targetId: createdBase.id,
              actionUrl: `/salon/appointments?bookingId=${createdBase.id}`,
              dedupeKey: `booking-created:${createdBase.id}:${userId}`,
            })),
            skipDuplicates: true,
          });
        }

        if (combo) {
          const comboUpdated = await tx.$executeRaw`
            UPDATE combos SET used_count = used_count + 1
            WHERE id = ${combo.id}
              AND deleted_at IS NULL
              AND status = 'ACTIVE'
              AND (max_usage IS NULL OR used_count < max_usage)`;
          if (comboUpdated === 0) throw new ConflictException('Combo vừa hết lượt sử dụng — vui lòng chọn dịch vụ khác');
        }

        return createdBase.id;
      },
      { conflictMessage: 'Khung giờ này vừa được người khác đặt. Vui lòng chọn giờ khác.' },
    );

    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        customer: { include: { user: { select: { id: true, fullName: true, email: true, phone: true, avatarMediaId: true } } } },
        branch: { include: { business: true } },
        bookingServices: { include: { service: true, staff: true } },
        overbookingOverride: true,
      },
    });
    if (!booking) {
      throw new ConflictException('Không thể đọc lại lịch hẹn vừa tạo');
    }

    // Realtime is best-effort; the outbox is the durable notification source.
    try {
      this.schedulerGateway.notifyBookingCreated(booking);
    } catch {
      this.remediationLogger.warn(`Realtime booking notification delayed for booking ${booking.id}`);
    }

    return booking;
  }

  async expirePendingHolds(branchId?: string): Promise<number> {
    const now = new Date();
    const expired = await this.prisma.booking.findMany({
      where: {
        branchId: branchId || undefined,
        status: 'PENDING', pendingExpiresAt: { lte: now }, deletedAt: null,
        // A verified correction can close an item while the parent awaits
        // operational/financial completion. Never expire proven execution.
        bookingServices: { none: { status: { in: ['IN_PROGRESS', 'COMPLETED'] } } },
      },
      select: {
        id: true,
        voucherId: true,
        bookingServices: {
          where: { comboId: { not: null } },
          select: { comboId: true },
          take: 1,
        },
      },
      take: 500,
    });
    if (expired.length === 0) return 0;
    const expiredIds = await withSerializableTransaction(this.prisma, async (tx) => {
      const ids: string[] = [];
      for (const item of expired) {
        const claimed = await tx.booking.updateMany({
          where: { id: item.id, status: 'PENDING', pendingExpiresAt: { lte: now },
            bookingServices: { none: { status: { in: ['IN_PROGRESS', 'COMPLETED'] } } } },
          data: { status: 'EXPIRED', pendingExpiresAt: null },
        });
        if (claimed.count !== 1) continue;
        ids.push(item.id);
        await cancelUnfinishedBookingItems(tx, item.id);
        await tx.bookingStatusHistory.create({
          data: { bookingId: item.id, status: 'EXPIRED', note: 'Hết thời gian giữ chỗ' },
        });
        await this.releaseBookingBenefits(
          tx,
          item.id,
          item.voucherId,
          item.bookingServices[0]?.comboId ?? null,
        );
      }
      return ids;
    }, { conflictMessage: 'Danh sách giữ chỗ vừa thay đổi, vui lòng thử lại' });
    await emitCommittedBookingUpdates(this.prisma, this.schedulerGateway, expiredIds);
    return expiredIds.length;
  }

  async releaseBookingBenefits(
    tx: any,
    bookingId: string,
    voucherId?: string | null,
    comboId?: string | null,
  ) {
    if (voucherId) {
      const released = await tx.voucherRedemption.updateMany({
        where: { bookingId, voucherId, status: { in: ['RESERVED', 'APPLIED'] } },
        data: { status: 'RELEASED', releasedAt: new Date() },
      });
      if (released.count > 0) {
        await tx.voucher.updateMany({
          where: { id: voucherId, usedQuantity: { gt: 0 } },
          data: { usedQuantity: { decrement: 1 } },
        });
      }
    }
    await tx.promotionRedemption.updateMany({
      where: { bookingId, status: { in: ['RESERVED', 'APPLIED'] } },
      data: { status: 'RELEASED', releasedAt: new Date() },
    });
    await tx.priceAdjustment.updateMany({
      where: { bookingId, status: { in: ['RESERVED', 'APPLIED'] } },
      data: { status: 'RELEASED', releasedAt: new Date() },
    });
    if (comboId) {
      await tx.combo.updateMany({
        where: { id: comboId, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    }
  }

  /**
   * Saga compensation for a multi-booking command such as recurring creation.
   * Rows are never hard-deleted: each successful reservation is conditionally
   * cancelled, receives history, and releases voucher/combo capacity in the
   * same serializable transaction.
   */
  async compensateCreatedBookings(
    bookingIds: string[],
    reason: string,
  ): Promise<number> {
    if (bookingIds.length === 0) return 0;
    const compensatedIds = await withSerializableTransaction(
      this.prisma,
      async (tx) => {
        const rows = await tx.booking.findMany({
          where: {
            id: { in: bookingIds },
            status: { in: ['PENDING', 'CONFIRMED'] },
            deletedAt: null,
          },
          select: {
            id: true,
            status: true,
            voucherId: true,
            bookingServices: {
              where: { comboId: { not: null } },
              select: { comboId: true },
              take: 1,
            },
          },
        });
        const ids: string[] = [];
        for (const row of rows) {
          const claimed = await tx.booking.updateMany({
            where: { id: row.id, status: row.status },
            data: {
              status: 'CANCELLED',
              pendingExpiresAt: null,
              cancelledAt: new Date(),
              cancelledByType: 'SYSTEM',
              cancelReason: reason,
            },
          });
          if (claimed.count !== 1) continue;
          ids.push(row.id);
          await cancelUnfinishedBookingItems(tx, row.id);
          await tx.bookingStatusHistory.create({
            data: {
              bookingId: row.id,
              status: 'CANCELLED',
              note: reason,
            },
          });
          await this.releaseBookingBenefits(
            tx,
            row.id,
            row.voucherId,
            row.bookingServices[0]?.comboId ?? null,
          );
        }
        return ids;
      },
      {
        conflictMessage:
          'Không thể hoàn tác đầy đủ chuỗi lịch vừa tạo; cần kiểm tra thủ công',
      },
    );
    await emitCommittedBookingUpdates(this.prisma, this.schedulerGateway, compensatedIds);
    return compensatedIds.length;
  }

  async cancelRecurringPlanOccurrences(
    recurringPlanId: string,
    bookingIds: string[],
    changedBy: string,
    reason: string,
  ): Promise<number> {
    const cancelledIds = await withSerializableTransaction(
      this.prisma,
      async (tx) => {
        if (bookingIds.length > 0) {
          await tx.$queryRaw`
            SELECT id FROM bookings
            WHERE id IN (${Prisma.join(bookingIds)})
            ORDER BY id
            FOR UPDATE
          `;
        }
        const rows = await tx.booking.findMany({
          where: {
            id: { in: bookingIds },
            recurringPlanId,
            deletedAt: null,
            status: { in: ['PENDING', 'CONFIRMED'] },
          },
          select: {
            id: true,
            status: true,
            appointmentDate: true,
            appointmentStartTime: true,
            totalAmount: true,
            voucherId: true,
            branch: { select: { businessId: true } },
            bookingServices: {
              where: { comboId: { not: null } },
              select: { comboId: true },
              take: 1,
            },
          },
        });

        const ids: string[] = [];
        for (const row of rows) {
          assertStatusTransition(row.status, 'CANCELLED');
          assertActorStatusTransition(
            ['CUSTOMER'],
            row.status,
            'CANCELLED',
          );
          assertCustomerDirectCancellation(combineAppointmentDateTime(row.appointmentDate, row.appointmentStartTime));
          const transitionNote = reason;
          const claimed = await tx.booking.updateMany({
            where: { id: row.id, status: row.status },
            data: {
              status: 'CANCELLED',
              pendingExpiresAt: null,
              cancelledAt: new Date(),
              cancelledBy: changedBy,
              cancelledByType: 'CUSTOMER',
              cancelReason: transitionNote,
              cancellationFeeAmount: null,
            },
          });
          if (claimed.count !== 1) {
            throw new ConflictException(
              'Một kỳ trong chuỗi vừa thay đổi; chưa hủy kỳ nào',
            );
          }
          await cancelUnfinishedBookingItems(tx, row.id);
          await tx.bookingStatusHistory.create({
            data: {
              bookingId: row.id,
              status: 'CANCELLED',
              changedBy,
              note: transitionNote,
            },
          });
          await this.releaseBookingBenefits(
            tx,
            row.id,
            row.voucherId,
            row.bookingServices[0]?.comboId ?? null,
          );
          ids.push(row.id);
        }
        await tx.recurringBookingPlan.update({
          where: { id: recurringPlanId },
          data: { status: 'CANCELLED' },
        });
        return ids;
      },
      {
        conflictMessage:
          'Chuỗi lịch vừa thay đổi bởi yêu cầu khác, vui lòng tải lại',
      },
    );

    await Promise.allSettled(
      cancelledIds.map((bookingId) =>
        notifyBookingBothParties(
          this.prisma,
          bookingId,
          'BOOKING_CANCELLED' as any,
          'Kỳ trong chuỗi lịch đã được hủy',
          reason,
        ),
      ),
    );
    await emitCommittedBookingUpdates(this.prisma, this.schedulerGateway, cancelledIds);
    return cancelledIds.length;
  }

  /**
   * API Scheduler: Lấy danh sách Staff và Bookings trong tuần/ngày
   */
  async getSchedulerData(
    branchId: string,
    startDate: string,
    endDate: string,
    options: { staffId?: string; redactCustomerContact?: boolean } = {},
  ) {
    const rangeStart = new Date(startDate);
    const rangeEnd = new Date(endDate);
    if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime())) {
      throw new BadRequestException('Khoảng ngày scheduler không hợp lệ');
    }
    const staff = await this.prisma.staffProfile.findMany({
      where: {
        branchId,
        status: 'ACTIVE',
        ...(options.staffId ? { id: options.staffId } : {}),
      },
      include: {
        user: { select: { id: true, fullName: true, avatarMedia: { select: { url: true } } } },
      },
      orderBy: { user: { fullName: 'asc' } },
    });

    const bookings = await this.prisma.booking.findMany({
      where: {
        branchId,
        ...(options.staffId
          ? { bookingServices: { some: { staffId: options.staffId } } }
          : {}),
        appointmentDate: {
          gte: appointmentDateFromInstant(rangeStart),
          lte: appointmentDateFromInstant(rangeEnd),
        },
        deletedAt: null,
      },
      include: {
        customer: { include: { user: { select: { id: true, fullName: true, email: true, phone: true, avatarMediaId: true } } } },
        branch: { select: { id: true, name: true, timezone: true, business: { select: { id: true, name: true } } } },
        bookingServices: { include: { ...BOOKING_TIMING_AUDIT_INCLUDE, service: true, staff: { include: { user: { select: { id: true, fullName: true } } } } } },
        overbookingOverride: true,
      },
      orderBy: [{ appointmentDate: 'asc' }, { appointmentStartTime: 'asc' }],
    });

    const serverNow = new Date();
    const timedBookings = bookings.map((booking) => withBookingTiming(booking, serverNow));
    if (!options.redactCustomerContact) return { staff, bookings: timedBookings };
    return {
      staff: staff.map((person) => ({ id: person.id, fullName: person.fullName,
        position: person.position, branchId: person.branchId, status: person.status,
        user: person.user ? { id: person.user.id, fullName: person.user.fullName, avatarMedia: person.user.avatarMedia } : null })),
      bookings: timedBookings.map((booking) => staffBookingView(booking, options.staffId ?? '')),
    };
  }

  /**
   * Customer-facing API: lấy danh sách slot trống của staff trong 1 ngày.
   *
   * Logic:
   *  - Tính duration từ serviceIds
   *  - Nếu staffId = null: lấy slot trống của TẤT CẢ staff active trong branch
   *  - Nếu staffId có giá trị: chỉ lấy slot của staff đó
   *  - Sinh slot theo bước SLOT_STEP_MIN phút trong khung giờ làm
   *  - Loại slot overlap với booking hiện tại (status != CANCELLED/NO_SHOW)
   *  - Loại slot đã qua (so với hiện tại)
   */
  async getAvailableSlots(params: {
    branchId: string;
    staffId: string | null;
    serviceIds: string[];
    date: string; // ISO date YYYY-MM-DD
    variantSelections?: Record<string, string>;
  }, leadContext?: BookingLeadContext) {
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.date);
    const day = dateMatch ? new Date(`${params.date}T00:00:00.000Z`) : null;
    if (!day || Number(dateMatch?.[1]) < 1 || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== params.date) {
      throw new BadRequestException('Ngày chọn lịch không hợp lệ.');
    }
    const selections = params.variantSelections;
    if (selections != null && (typeof selections !== 'object' || Array.isArray(selections) ||
        Object.entries(selections).some(([serviceId, variantId]) =>
          !params.serviceIds.includes(serviceId) || typeof variantId !== 'string' || !variantId.trim()))) {
      throw new BadRequestException('Lựa chọn biến thể dịch vụ không hợp lệ.');
    }
    await this.expirePendingHolds(params.branchId);
    const SLOT_STEP_MIN = 30;
    const branchReady = await this.prisma.branch.findFirst({
      where: {
        id: params.branchId, status: 'ACTIVE', deletedAt: null,
        business: { status: { in: ['APPROVED', 'ACTIVE'] }, bookingRestrictedAt: null, deletedAt: null },
      },
      select: { id: true, ...bookingPolicySummarySelect },
    });
    if (!branchReady) throw new BadRequestException('Chi nhánh chưa sẵn sàng nhận lịch.');
    if (leadContext?.authorizedCounter) {
      assertBookingChannelAllowed(leadContext.source ?? 'STAFF_CREATED', bookingPolicyFromBranch(branchReady));
    }

    const services = await this.prisma.branchServiceOffering.findMany({
      where: {
        id: { in: params.serviceIds },
        branchId: params.branchId,
        status: 'ACTIVE',
        bookable: true,
        deletedAt: null,
      },
    });
    if (services.length === 0) {
      throw new BadRequestException('Dịch vụ này hiện không nhận đặt lịch tại chi nhánh đã chọn.');
    }
    if (services.length !== new Set(params.serviceIds).size) {
      throw new BadRequestException('Dịch vụ này hiện không nhận đặt lịch tại chi nhánh đã chọn.');
    }
    const selectedVariantIds = Object.values(params.variantSelections ?? {});
    const variants = selectedVariantIds.length
      ? await this.prisma.serviceVariant.findMany({
          where: { id: { in: selectedVariantIds }, serviceId: { in: params.serviceIds }, status: 'ACTIVE', deletedAt: null },
        })
      : [];
    if (variants.length !== new Set(selectedVariantIds).size) throw new BadRequestException('Biến thể dịch vụ không hợp lệ');
    const variantsByService = new Map(variants.map((variant) => [variant.serviceId, variant]));
    const totalDuration = services.reduce((sum, service) => {
      const variant = variantsByService.get(service.id);
      if (variant && variant.priceType === 'QUOTE' && !leadContext?.authorizedCounter) {
        throw new BadRequestException('Lựa chọn này cần báo giá trước khi đặt trực tuyến');
      }
      return sum + Number(variant?.bufferBeforeMinutes ?? 0) +
        Number(variant?.durationMinutes ?? service.durationMinutes ?? 0) +
        Number(variant?.bufferAfterMinutes ?? 0);
    }, 0);
    if (totalDuration <= 0) {
      throw new BadRequestException('Tổng thời lượng dịch vụ phải > 0');
    }
    assertValidDuration(totalDuration);

    const dayOfWeek = day.getUTCDay();
    const [holiday, specialDay, branchWorkingHour] = await Promise.all([
      this.prisma.branchHoliday.findUnique({
        where: { branchId_date: { branchId: params.branchId, date: day } },
      }),
      this.prisma.specialWorkingDay.findFirst({
        where: { branchId: params.branchId, date: day },
      }),
      this.prisma.branchWorkingHour.findUnique({
        where: {
          branchId_dayOfWeek: { branchId: params.branchId, dayOfWeek },
        },
      }),
    ]);
    if ((holiday?.isClosed && !specialDay) ||
        (!specialDay && (!branchWorkingHour || branchWorkingHour.isClosed))) {
      return { slots: [], serverNow: new Date(), message: 'Chi nhánh đóng cửa trong ngày đã chọn' };
    }
    const windowStart = combineAppointmentDateTime(
      day,
      specialDay?.startTime ?? branchWorkingHour!.openTime,
    );
    const windowEnd = combineAppointmentDateTime(
      day,
      specialDay?.endTime ?? branchWorkingHour!.closeTime,
    );
    // Get staff(s) to check
    let staffList;
    if (params.staffId) {
      const staff = await this.prisma.staffProfile.findUnique({
        where: { id: params.staffId },
        include: {
          staffServices: true,
          user: { select: { fullName: true, isActive: true, deletedAt: true } },
        },
      });
      if (!staff || staff.branchId !== params.branchId) {
        throw new BadRequestException('Nhân viên không thuộc chi nhánh này');
      }
      if (staff.status !== 'ACTIVE') {
        throw new BadRequestException('Nhân viên không khả dụng');
      }
      if (!staff.isBookable || (staff.userId && (!staff.user?.isActive || staff.user.deletedAt))) {
        throw new BadRequestException('Nhân sự này chưa được cấu hình nhận lịch');
      }
      staffList = [staff];
    } else {
      // Get all active staff for this branch who can do the requested services
      staffList = await this.prisma.staffProfile.findMany({
        where: {
          branchId: params.branchId,
          status: 'ACTIVE',
          deletedAt: null,
          isBookable: true,
          OR: [{ userId: null }, { user: { is: { isActive: true, deletedAt: null } } }],
          staffServices: {
            some: { serviceId: { in: params.serviceIds } }
          }
        },
        include: {
          staffServices: true,
          user: { select: { fullName: true, isActive: true, deletedAt: true } },
        },
      });
    }

    staffList = staffList.filter((staff) => {
      const skills = new Set(staff.staffServices.map((item) => item.serviceId));
      return params.serviceIds.every((serviceId) => skills.has(serviceId));
    });

    if (staffList.length === 0) {
      return { slots: [], serverNow: new Date(), message: 'Không có nhân viên khả dụng cho dịch vụ này' };
    }

    const bookingPolicy = await this.platformSettings.getEffective();
    const now = new Date();
    const earliestStart = now.getTime() + bookingLeadMilliseconds(
      bookingPolicy.minBookingLeadTimeHours, leadContext?.source ?? 'STAFF_CREATED', leadContext,
    );
    const latestStart = now.getTime() + bookingPolicy.maxAdvanceBookingDays * 24 * 60 * 60 * 1000;
    const allSlots: { start: string; end: string; staffId: string; staffName: string }[] = [];

    for (const staff of staffList) {
      // Get existing bookings for this staff
      const existingBookings = await this.prisma.bookingService.findMany({
        where: {
          staffId: staff.id,
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
          booking: {
            deletedAt: null,
            status: { in: [...BLOCKING_BOOKING_STATUSES] },
          },
          OR: [{ booking: { appointmentDate: day } }, { status: 'IN_PROGRESS' }],
        },
        include: {
          booking: {
            select: {
              appointmentDate: true,
              appointmentStartTime: true,
              appointmentEndTime: true,
            },
          },
        },
      });

      const starts = new Set<number>();
      for (let cursor = windowStart.getTime(); cursor + totalDuration * 60000 <= windowEnd.getTime(); cursor += SLOT_STEP_MIN * 60000) starts.add(cursor);
      if (leadContext?.authorizedCounter) {
        // Counter creation already accepts any future minute. Offer that
        // earliest minute as well as the normal grid, without inventing a lead
        // tolerance or permitting the past/current instant.
        const nearest = Math.max(windowStart.getTime(), Math.ceil((now.getTime() + 1) / 60000) * 60000);
        if (nearest + totalDuration * 60000 <= windowEnd.getTime()) starts.add(nearest);
      }
      for (const cursor of [...starts].sort((left, right) => left - right)) {
        const slotStart = new Date(cursor);
        const slotEnd = new Date(cursor + totalDuration * 60000);

        // Offer only starts accepted by create(), including both policy boundaries.
        if (slotStart > now && slotStart.getTime() >= earliestStart && slotStart.getTime() <= latestStart) {
          let validByDomainRules = true;
          for (const serviceId of params.serviceIds) {
            try {
              await validateStaffForService(
                this.prisma,
                staff.id,
                serviceId,
                slotStart,
                slotEnd,
                params.branchId,
              );
            } catch (error) {
              if (error instanceof BadRequestException) {
                validByDomainRules = false;
                break;
              }
              throw error;
            }
          }
          if (!validByDomainRules) {
            continue;
          }
          const hasOverlap = existingBookings.some((item) => {
            if (item.status === 'IN_PROGRESS' && (!item.itemEndAt || item.itemEndAt < now) && (!item.itemStartAt || item.itemStartAt < slotEnd)) return true;
            const interval = item.itemStartAt && item.itemEndAt
              ? { start: item.itemStartAt, end: item.itemEndAt }
              : toBookingInterval(
                  item.booking.appointmentDate,
                  item.booking.appointmentStartTime,
                  item.booking.appointmentEndTime,
                );
            return interval.start < slotEnd && interval.end > slotStart;
          });
          if (!hasOverlap) {
            allSlots.push({
              start: slotStart.toISOString(),
              end: slotEnd.toISOString(),
              staffId: staff.id,
              staffName: staff.user?.fullName || 'Staff',
            });
          }
        }

      }
    }

    // Sort by time, then return unique time slots (dedupe across staff)
    allSlots.sort((a, b) => a.start.localeCompare(b.start));
    const responseNow = new Date();
    const finalEarliest = responseNow.getTime() + bookingLeadMilliseconds(bookingPolicy.minBookingLeadTimeHours, leadContext?.source ?? 'STAFF_CREATED', leadContext);
    const freshSlots = allSlots.filter(slot => Date.parse(slot.start) > responseNow.getTime() && Date.parse(slot.start) >= finalEarliest);
    const uniqueSlots = freshSlots.filter((slot, idx, arr) =>
      idx === 0 || slot.start !== arr[idx - 1].start
    ).map(({ start, end }) => ({ start, end }));

    return {
      branchId: params.branchId,
      date: params.date,
      totalDuration,
      staffCount: staffList.length,
      slots: uniqueSlots,
      serverNow: responseNow,
    };
  }

  /**
   * Di chuyển lịch hẹn (Đổi giờ / Đổi thợ) — dùng policy cấp salon.
   *
   * LƯU Ý NGHIỆP VỤ:
   *  - Nếu khách gửi yêu cầu đổi lịch qua AppointmentChangeRequest → salon duyệt.
   *  - KHÔNG update thẳng appointment_start_time → giữ dấu vết yêu cầu gốc.
   *  - Hàm này chỉ dùng khi salon đã duyệt hoặc admin can thiệp.
   */
  async moveBooking(id: string, newStartTime: string, newEndTime: string, newStaffId: string, actorId?: string) {
    const startTime = new Date(newStartTime);
    const endTime = new Date(newEndTime);
    if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) {
      throw new BadRequestException('newStartTime hoặc newEndTime không hợp lệ');
    }
    if (endTime.getTime() <= startTime.getTime()) {
      throw new BadRequestException('newEndTime phải sau newStartTime');
    }
    if (!sameAppointmentDate(startTime, endTime)) {
      throw new BadRequestException('Booking qua ngày chưa được hỗ trợ');
    }
    const storedAppointment = normalizeAppointmentForStorage(startTime, endTime);

    const existing = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        bookingServices: true,
        branch: { select: { businessId: true } },
      },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy lịch hẹn');
    assertPendingHoldAllowsScheduling(existing);
    assertUnstartedBookingItems(existing.bookingServices);
    const existingInterval = toBookingInterval(
      existing.appointmentDate,
      existing.appointmentStartTime,
      existing.appointmentEndTime,
    );
    if (
      endTime.getTime() - startTime.getTime() !==
      existingInterval.end.getTime() - existingInterval.start.getTime()
    ) {
      throw new BadRequestException('Di chuyển lịch phải giữ nguyên thời lượng; hãy dùng chức năng đổi thời lượng riêng');
    }

    // Reschedule cutoff theo policy salon (mặc định 1h)
    const cutoffHours = await resolveRescheduleCutoffHours(
      this.prisma,
      existing.branch.businessId,
    );
    const diffMs = existingInterval.start.getTime() - Date.now();
    if (diffMs < cutoffHours * 60 * 60 * 1000) {
      throw new BadRequestException(
        `Chỉ có thể đổi lịch trước giờ hẹn ít nhất ${cutoffHours} giờ`,
      );
    }

    for (const item of shiftBookingTimeline(existing.bookingServices, existingInterval.start, startTime)) {
      await validateStaffForService(
        this.prisma,
        newStaffId,
        item.serviceId,
        item.nextStart,
        item.nextEnd,
        existing.branchId,
      );
      await assertNoOverlap(this.prisma, newStaffId, id, item.nextStart, item.nextEnd);
    }
    await assertCustomerNotDoubleBooked(
      this.prisma,
      existing.customerId,
      id,
      startTime,
      endTime,
    );

    const booking = await withSerializableTransaction(this.prisma, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM bookings WHERE id = ${id} FOR UPDATE`;
      const locked = await tx.booking.findUnique({
        where: { id },
        include: {
          bookingServices: true,
          branch: { select: { businessId: true } },
        },
      });
      if (!locked) throw new NotFoundException('Không tìm thấy lịch hẹn');
      assertPendingHoldAllowsScheduling(locked);
      this.assertMutableScheduleStatus(locked.status);

      assertUnstartedBookingItems(locked.bookingServices);

      const lockedStart = combineAppointmentDateTime(
        locked.appointmentDate,
        locked.appointmentStartTime,
      );
      if (lockedStart.getTime() - Date.now() < cutoffHours * 60 * 60 * 1000) {
        throw new BadRequestException(
          `Chỉ có thể đổi lịch trước giờ hẹn ít nhất ${cutoffHours} giờ`,
        );
      }

      const lockedInterval = toBookingInterval(
        locked.appointmentDate,
        locked.appointmentStartTime,
        locked.appointmentEndTime,
      );
      if (
        endTime.getTime() - startTime.getTime() !==
        lockedInterval.end.getTime() - lockedInterval.start.getTime()
      ) {
        throw new ConflictException('Lịch hẹn đã đổi thời lượng; vui lòng tải lại');
      }
      const transactionClient = tx as unknown as PrismaService;
      const shiftedItems = shiftBookingTimeline(locked.bookingServices, lockedInterval.start, startTime);
      for (const item of shiftedItems) {
        await validateStaffForService(
          transactionClient,
          newStaffId,
          item.serviceId,
          item.nextStart,
          item.nextEnd,
          locked.branchId,
        );
        await assertNoOverlap(
          transactionClient,
          newStaffId,
          id,
          item.nextStart,
          item.nextEnd,
        );
      }
      await assertCustomerNotDoubleBooked(
        transactionClient,
        locked.customerId,
        id,
        startTime,
        endTime,
      );

      for (const item of shiftedItems) {
        await auditProviderReassignment(tx, { ...item, bookingId: id }, newStaffId, actorId, 'Đổi phân công khi dời lịch chưa bắt đầu');
        await tx.bookingService.update({
          where: { id: item.id },
          data: {
            staffId: newStaffId,
            itemStartAt: item.nextStart,
            itemEndAt: item.nextEnd,
            revision: { increment: 1 },
          },
        });
      }

      const updated = await tx.booking.update({
        where: { id },
        data: {
          appointmentDate: storedAppointment.appointmentDate,
          appointmentStartTime: storedAppointment.appointmentStartTime,
          appointmentEndTime: storedAppointment.appointmentEndTime,
        },
        include: {
          customer: { include: { user: { select: { id: true, fullName: true, email: true, phone: true, avatarMediaId: true } } } },
          branch: { include: { business: true } },
          bookingServices: { include: { service: true, staff: true } },
        },
      });
      // Ghi status_history (admin move thì ghi cả audit)
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: id,
          status: updated.status,
          changedBy: undefined,
          note: `Reschedule sang ${startTime.toISOString()} với staff ${newStaffId}`,
        },
      });
      return updated;
    }, {
      conflictMessage:
        'Khung giờ vừa được thay đổi bởi yêu cầu khác, vui lòng tải lại',
    });

    try {
      await notifyBookingBothParties(
        this.prisma,
        id,
        'BOOKING_RESCHEDULE_APPROVED',
        'Lịch hẹn đã được dời',
        `Thời gian mới: ${startTime.toLocaleString('vi-VN')}`,
      );
    } catch {
      this.remediationLogger.warn(`Notification delivery delayed for moved booking ${id}`);
    }
    await emitCommittedBookingUpdate(this.schedulerGateway, booking);
    return booking;
  }

  /**
   * Đổi thời lượng lịch hẹn (Resize) — có overlap check.
   */
  async resizeBooking(id: string, newEndTime: string) {
    const bookingExisting = await this.prisma.booking.findUnique({
      where: { id },
      include: { bookingServices: true },
    });
    if (!bookingExisting) throw new NotFoundException('Booking not found');
    assertPendingHoldAllowsScheduling(bookingExisting);
    this.assertMutableScheduleStatus(bookingExisting.status);
    const activeItems = bookingExisting.bookingServices.filter((item) =>
      ['SCHEDULED', 'IN_PROGRESS'].includes(item.status),
    );
    if (activeItems.length !== 1) {
      throw new BadRequestException('Đổi thời lượng trực tiếp chỉ hỗ trợ lịch có một dịch vụ đang hoạt động');
    }

    const existingInterval = toBookingInterval(
      bookingExisting.appointmentDate,
      bookingExisting.appointmentStartTime,
      bookingExisting.appointmentEndTime,
    );
    const newEnd = new Date(newEndTime);
    if (isNaN(newEnd.getTime()) || newEnd <= existingInterval.start) {
      throw new BadRequestException('newEndTime phải sau appointmentStartTime');
    }
    if (!sameAppointmentDate(existingInterval.start, newEnd)) {
      throw new BadRequestException('Booking qua ngày chưa được hỗ trợ');
    }

    const activeItem = activeItems[0];
    const itemStart = activeItem.itemStartAt ?? existingInterval.start;
    const staffId = activeItem.staffId;
    if (staffId) {
      await validateStaffForService(
        this.prisma,
        staffId,
        activeItem.serviceId,
        itemStart,
        newEnd,
        bookingExisting.branchId,
      );
      await assertNoOverlap(
        this.prisma,
        staffId,
        id,
        itemStart,
        newEnd,
      );
    }

    const booking = await withSerializableTransaction(
      this.prisma,
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM bookings WHERE id = ${id} FOR UPDATE`;
        const locked = await tx.booking.findUnique({
          where: { id },
          include: { bookingServices: true },
        });
        if (!locked) throw new NotFoundException('Booking not found');
        assertPendingHoldAllowsScheduling(locked);
        this.assertMutableScheduleStatus(locked.status);
        const lockedActiveItems = locked.bookingServices.filter((item) =>
          ['SCHEDULED', 'IN_PROGRESS'].includes(item.status),
        );
        if (lockedActiveItems.length !== 1) {
          throw new ConflictException('Danh sách dịch vụ vừa thay đổi; vui lòng tải lại');
        }

        const lockedInterval = toBookingInterval(
          locked.appointmentDate,
          locked.appointmentStartTime,
          locked.appointmentEndTime,
        );
        if (
          newEnd <= lockedInterval.start ||
          !sameAppointmentDate(lockedInterval.start, newEnd)
        ) {
          throw new ConflictException(
            'Lịch hẹn đã được thay đổi; thời gian kết thúc mới không còn hợp lệ',
          );
        }

        const lockedItem = lockedActiveItems[0];
        const lockedItemStart = lockedItem.itemStartAt ?? lockedInterval.start;
        const lockedStaffId = lockedItem.staffId;
        const transactionClient = tx as unknown as PrismaService;
        if (lockedStaffId) {
          await validateStaffForService(
            transactionClient,
            lockedStaffId,
            lockedItem.serviceId,
            lockedItemStart,
            newEnd,
            locked.branchId,
          );
          await assertNoOverlap(
            transactionClient,
            lockedStaffId,
            id,
            lockedItemStart,
            newEnd,
          );
        }
        await assertCustomerNotDoubleBooked(
          transactionClient,
          locked.customerId,
          id,
          lockedInterval.start,
          newEnd,
        );

        await tx.bookingService.update({
          where: { id: lockedItem.id },
          data: {
            itemStartAt: lockedItemStart,
            itemEndAt: newEnd,
            durationMinutes: Math.ceil((newEnd.getTime() - lockedItemStart.getTime()) / 60_000),
          },
        });
        const updated = await tx.booking.update({
          where: { id },
          data: {
            appointmentEndTime: normalizeAppointmentForStorage(
              lockedInterval.start,
              newEnd,
            ).appointmentEndTime,
          },
          include: {
            customer: { include: { user: { select: { id: true, fullName: true, email: true, phone: true, avatarMediaId: true } } } },
            bookingServices: { include: { service: true, staff: true } },
          },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: id,
            status: updated.status,
            note: `Resize đến ${newEnd.toISOString()}`,
          },
        });
        return updated;
      },
      {
        conflictMessage:
          'Lịch hẹn vừa được thay đổi bởi yêu cầu khác, vui lòng tải lại',
      },
    );

    this.schedulerGateway.notifyBookingUpdated(booking);
    return booking;
  }

  /**
   * Phân công thợ — có validate staff + overlap.
   */
  async assignStaff(id: string, staffId: string, actorId?: string) {
    const bookingExisting = await this.prisma.booking.findUnique({
      where: { id },
      include: { bookingServices: true },
    });
    if (!bookingExisting) throw new NotFoundException('Booking not found');
    assertPendingHoldAllowsScheduling(bookingExisting);
    this.assertMutableScheduleStatus(bookingExisting.status);
    if (bookingExisting.bookingServices.some(item => item.status !== 'SCHEDULED')) {
      throw new ConflictException('Chỉ phân công hàng loạt khi mọi dịch vụ chưa bắt đầu. Dùng thao tác từng dịch vụ để giữ lịch sử thực hiện.');
    }
    if (!actorId) throw new BadRequestException('Thiếu người thực hiện phân công');
    const bookingInterval = toBookingInterval(
      bookingExisting.appointmentDate,
      bookingExisting.appointmentStartTime,
      bookingExisting.appointmentEndTime,
    );

    // Validate every service capability and its concrete timeline interval.
    for (const item of bookingExisting.bookingServices) {
      const itemStart = item.itemStartAt ?? bookingInterval.start;
      const itemEnd = item.itemEndAt ?? new Date(itemStart.getTime() + item.durationMinutes * 60_000);
      await validateStaffForService(
        this.prisma,
        staffId,
        item.serviceId,
        itemStart,
        itemEnd,
        bookingExisting.branchId,
      );
      await assertNoOverlap(this.prisma, staffId, id, itemStart, itemEnd);
    }

    const booking = await withSerializableTransaction(
      this.prisma,
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM bookings WHERE id = ${id} FOR UPDATE`;
        const locked = await tx.booking.findUnique({
          where: { id },
          include: { bookingServices: true },
        });
        if (!locked) throw new NotFoundException('Booking not found');
        assertPendingHoldAllowsScheduling(locked);
        this.assertMutableScheduleStatus(locked.status);
        if (locked.bookingServices.some(item => item.status !== 'SCHEDULED')) {
          throw new ConflictException('Dịch vụ đã bắt đầu hoặc kết thúc; không được ghi đè phân công hàng loạt.');
        }
        const lockedInterval = toBookingInterval(
          locked.appointmentDate,
          locked.appointmentStartTime,
          locked.appointmentEndTime,
        );
        const transactionClient = tx as unknown as PrismaService;
        for (const item of locked.bookingServices) {
          const itemStart = item.itemStartAt ?? lockedInterval.start;
          const itemEnd = item.itemEndAt ?? new Date(itemStart.getTime() + item.durationMinutes * 60_000);
          await validateStaffForService(
            transactionClient,
            staffId,
            item.serviceId,
            itemStart,
            itemEnd,
            locked.branchId,
          );
          await assertNoOverlap(
            transactionClient,
            staffId,
            id,
            itemStart,
            itemEnd,
          );
        }

        const updated = await tx.booking.update({
          where: { id },
          data: {
            bookingServices: {
              updateMany: {
                where: { bookingId: id, status: 'SCHEDULED' },
                data: { staffId, revision: { increment: 1 } },
              },
            },
          },
          include: {
            customer: { include: { user: { select: { id: true, fullName: true, email: true, phone: true, avatarMediaId: true } } } },
            bookingServices: { include: { service: true, staff: true } },
          },
        });
        const providerIds = [...new Set([staffId, ...locked.bookingServices.map(item => item.staffId).filter((value): value is string => Boolean(value))])];
        const providerUsers = new Map((await tx.staffProfile.findMany({ where: { id: { in: providerIds } }, select: { id: true, userId: true } }))
          .map(profile => [profile.id, profile.userId]));
        for (const item of locked.bookingServices) {
          const event = await tx.bookingServiceAdjustment.create({ data: {
            bookingServiceId: item.id, bookingId: id, actorId, action: 'REASSIGN',
            reason: 'Phân công chuyên viên cho các dịch vụ chưa bắt đầu', amountDelta: 0,
            version: await tx.bookingServiceAdjustment.count({ where: { bookingServiceId: item.id } }) + 1,
            beforeSnapshot: { status: item.status, staffId: item.staffId, staffUserId: item.staffId ? providerUsers.get(item.staffId) ?? null : null, revision: item.revision },
            afterSnapshot: { status: item.status, staffId, staffUserId: providerUsers.get(staffId) ?? null, revision: item.revision + 1 },
          } });
          await queueProviderReassignment(tx, { bookingId: id, itemId: item.id, eventId: event.id,
            previousStaffId: item.staffId, nextStaffId: staffId });
        }
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: id,
            changedBy: actorId,
            status: updated.status,
            note: `Phân công staff ${staffId}`,
          },
        });
        return updated;
      },
      {
        conflictMessage:
          'Nhân viên hoặc lịch hẹn vừa thay đổi, vui lòng tải lại',
      },
    );

    await emitCommittedBookingUpdate(this.schedulerGateway, booking);
    return booking;
  }

  /**
   * Thống kê tổng quan lịch hẹn (KPI cho AdminAppointmentsView)
   * + filter theo branchIds (multi-tenancy).
   */
  async getStats() {
    return this.getStatsForBranches(undefined);
  }

  async getStatsForBranches(branchIds?: string[]) {
    const filter = branchIds === undefined ? {} : { branchId: { in: branchIds } };
    const [total, pending, confirmed, checkedIn, inProgress, completed, cancelled, noShow] =
      await Promise.all([
        this.prisma.booking.count({ where: { deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'PENDING', deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'CONFIRMED', deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'CHECKED_IN', deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'IN_PROGRESS', deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'COMPLETED', deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'CANCELLED', deletedAt: null, ...filter } }),
        this.prisma.booking.count({ where: { status: 'NO_SHOW', deletedAt: null, ...filter } }),
      ]);

    return { total, pending, confirmed, checkedIn, inProgress, completed, cancelled, noShow };
  }

  /**
   * Lịch hẹn theo nhóm dịch vụ (cho tab "Theo Nhóm Dịch Vụ")
   */
  async getByCategory(categoryName: string, allowedBranchIds?: string[]) {
    const bookings = await this.prisma.booking.findMany({
      where: {
        deletedAt: null,
        ...(allowedBranchIds === undefined ? {} : { branchId: { in: allowedBranchIds } }),
        bookingServices: {
          some: {
            service: {
              category: { name: categoryName },
            },
          },
        },
      },
      include: {
        customer: {
          include: { user: { select: { id: true, fullName: true } } },
        },
        branch: {
          include: { business: { select: { id: true, name: true } } },
        },
        bookingServices: {
          include: {
            service: { include: { category: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const statusLabelMap: Record<string, string> = {
      PENDING: 'Mới',
      CONFIRMED: 'Đã xác nhận',
      IN_PROGRESS: 'Đang thực hiện',
      COMPLETED: 'Hoàn thành',
      CANCELLED: 'Đã huỷ',
      NO_SHOW: 'No-show',
    };

    return bookings.map((b) => ({
      id: b.bookingCode,
      customer_id: b.customer?.user?.id,
      customer_name: b.customer?.user?.fullName || 'N/A',
      salon_id: b.branch?.business?.id,
      salon_name: b.branch?.business?.name || b.branch?.name || 'N/A',
      service_category: categoryName,
      appointment_time: b.appointmentDate,
      status: statusLabelMap[b.status] || b.status,
    }));
  }

  /**
   * Lịch hẹn theo chi nhánh (cho tab "Theo Cơ Sở")
   */
  async getByBranch(branchId: string) {
    const bookings = await this.prisma.booking.findMany({
      where: { branchId, deletedAt: null },
      include: {
        customer: {
          include: { user: { select: { id: true, fullName: true } } },
        },
        branch: {
          include: { business: { select: { id: true, name: true } } },
        },
        bookingServices: {
          include: {
            service: { include: { category: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const statusLabelMap: Record<string, string> = {
      PENDING: 'Mới',
      CONFIRMED: 'Đã xác nhận',
      COMPLETED: 'Hoàn thành',
      CANCELLED: 'Đã huỷ',
      NO_SHOW: 'No-show',
    };

    const total = bookings.length;
    const completed = bookings.filter((b) => b.status === 'COMPLETED').length;
    const cancelled = bookings.filter((b) => b.status === 'CANCELLED').length;
    const noShow = bookings.filter((b) => b.status === 'NO_SHOW').length;

    return {
      stats: {
        total,
        completionRate: total ? Math.round((completed / total) * 100) : 0,
        cancellationRate: total ? Math.round((cancelled / total) * 100) : 0,
        noShowRate: total ? Math.round((noShow / total) * 100) : 0,
      },
      data: bookings.map((b) => ({
        id: b.bookingCode,
        customer_id: b.customer?.user?.id,
        customer_name: b.customer?.user?.fullName || 'N/A',
        salon_id: b.branch?.business?.id,
        salon_name: b.branch?.business?.name || b.branch?.name || 'N/A',
        service_category:
          b.bookingServices?.[0]?.service?.category?.name || 'N/A',
        appointment_time: b.appointmentDate,
        status: statusLabelMap[b.status] || b.status,
      })),
    };
  }

  /**
   * Lịch hẹn theo khách hàng (cho tab "Theo Người Dùng")
   */
  async getByCustomer(userId: string, allowedBranchIds?: string[]) {
    const customerProfile = await this.prisma.customerProfile.findFirst({
      where: { userId },
      include: { user: { select: { id: true, fullName: true, phone: true } } },
    });

    if (!customerProfile) {
      return { user: null, stats: null, data: [] };
    }

    const bookings = await this.prisma.booking.findMany({
      where: {
        customerId: customerProfile.id,
        deletedAt: null,
        ...(allowedBranchIds === undefined ? {} : { branchId: { in: allowedBranchIds } }),
      },
      include: {
        branch: {
          include: { business: { select: { id: true, name: true } } },
        },
        bookingServices: {
          include: {
            service: { include: { category: true } },
          },
        },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const statusLabelMap: Record<string, string> = {
      PENDING: 'Mới',
      CONFIRMED: 'Đã xác nhận',
      COMPLETED: 'Hoàn thành',
      CANCELLED: 'Đã huỷ',
      NO_SHOW: 'No-show',
    };

    const totalSpent = bookings
      .filter((b) => b.status === 'COMPLETED')
      .reduce((sum, b) => sum + Number(b.totalAmount), 0);

    return {
      user: {
        id: customerProfile.user.id,
        name: customerProfile.user.fullName,
        phone: customerProfile.user.phone,
      },
      stats: {
        totalBookings: bookings.length,
        frequencyPerMonth:
          bookings.length > 0
            ? Number((bookings.length / 6).toFixed(1))
            : 0,
        totalSpent,
      },
      data: bookings.map((b) => ({
        id: b.bookingCode,
        customer_id: userId,
        customer_name: customerProfile.user.fullName,
        salon_id: b.branch?.business?.id,
        salon_name: b.branch?.business?.name || b.branch?.name || 'N/A',
        service_category:
          b.bookingServices?.[0]?.service?.category?.name || 'N/A',
        appointment_time: b.appointmentDate,
        status: statusLabelMap[b.status] || b.status,
      })),
    };
  }

  /**
   * Reception check-in — records IN_PROGRESS transition if booking is CONFIRMED.
   */
  async checkin(bookingId: string, actorUserId: string, actorRoles: string[]) {
    return this.updateStatus(
      bookingId,
      'CHECKED_IN',
      actorUserId,
      'Receptionist check-in',
      'SALON',
      actorRoles,
    );
  }

}
