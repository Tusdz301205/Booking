import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { purchasedCancellationHours } from './purchased-policy.js';
const MANAGED_REASON = 'BOOKING_VIOLATION_SCORE_V1';
// One bounded row per violation kind; reads never replay or activate policy.
export async function readCustomerBookingPolicy(tx: Prisma.TransactionClient, customerId: string, businessId: string, now = new Date()) {
  const groups = await tx.bookingViolationEvent.groupBy({ by: ['type'], where: { customerId, businessId, voidedAt: null, occurredAt: { gte: new Date(+now - 90 * 86400000), lte: now } }, _count: { _all: true }, _sum: { points: true } });
  const lateCancellations = groups.find(g => g.type === 'LATE_CANCELLATION')?._count._all ?? 0, noShows = groups.find(g => g.type === 'NO_SHOW')?._count._all ?? 0;
  const score = groups.reduce((n, g) => n + (g._sum.points ?? 0), 0), row = await tx.customerBookingPolicy.findUnique({ where: { customerId_businessId: { customerId, businessId } } });
  const active = Boolean(row && +row.startsAt <= +now && +now < +row.endsAt);
  return { businessId, windowDays: 90, lateCancellations, noShows, score, warningLevel: score >= 3 ? 'WARNING_LEVEL_2' : score === 2 ? 'WARNING_LEVEL_1' : 'NORMAL',
    acknowledgmentRequired: score === 3 && !active, selfBookingAllowed: !active,
    restriction: row ? { active, startsAt: row.startsAt, endsAt: row.endsAt } : null };
}
// Mutations only: never call this to service a read. SQL replays the effective
// history server-side in stable timestamp/UUID order and returns one state.
export async function refreshBookingRestriction(tx: Prisma.TransactionClient, customerId: string, businessId: string, actorId: string, now: Date) {
  // Prisma's timestamp codec consumes session wall time; keep both raw replay
  // results and ORM policy reads/writes in the application's UTC convention.
  await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
  const [computed] = await tx.$queryRaw<{ startsAt: Date; endsAt: Date; triggerEventId: string }[]>`
    WITH events AS (
      SELECT id,occurred_at,points FROM booking_violation_events
      WHERE customer_id=${customerId}::uuid AND business_id=${businessId}::uuid AND voided_at IS NULL AND occurred_at<=${now.toISOString()}::timestamptz
    ), scored AS (
      SELECT e.*,lag(occurred_at) OVER (ORDER BY occurred_at,id) previous_at,
        sum(points) OVER (ORDER BY occurred_at RANGE BETWEEN interval '2160 hours' PRECEDING AND CURRENT ROW)
        -sum(points) OVER (PARTITION BY occurred_at)
        +sum(points) OVER (PARTITION BY occurred_at ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) score
      FROM events e
    ), grouped AS (
      SELECT scored.*,sum(CASE WHEN previous_at IS NULL OR previous_at+interval '720 hours'<=occurred_at THEN 1 ELSE 0 END)
        OVER (ORDER BY occurred_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) group_id FROM scored
    ), latest AS (
      SELECT group_id,min(occurred_at) FILTER (WHERE score>=4) starts_at,max(occurred_at) last_at
      FROM grouped GROUP BY group_id HAVING bool_or(score>=4) ORDER BY group_id DESC LIMIT 1
    ) SELECT starts_at "startsAt",last_at+interval '720 hours' "endsAt",
      (SELECT id FROM grouped WHERE grouped.group_id=latest.group_id ORDER BY occurred_at DESC,id DESC LIMIT 1) "triggerEventId" FROM latest`;
  const state = computed ?? { startsAt: null, endsAt: null, triggerEventId: null };
  const where = { customerId_businessId: { customerId, businessId } }, current = await tx.customerBookingPolicy.findUnique({ where });
  // This primitive owns only violation-derived restrictions. A differently
  // sourced restriction requires its own authorized correction workflow.
  if (current && current.reason !== MANAGED_REASON) return current;
  const encode = (value: { startsAt: Date; endsAt: Date; triggerEventId: string | null } | null) => value ? { startsAt: value.startsAt.toISOString(), endsAt: value.endsAt.toISOString(), triggerEventId: value.triggerEventId } : null;
  if (!state.triggerEventId || !state.startsAt || !state.endsAt) {
    if (!current) return null;
    // Only disposable derived policy is removed; events and appointment history
    // remain immutable, and the correction retains the full prior policy audit.
    await tx.customerBookingPolicy.delete({ where: { id: current.id } });
    await tx.auditLog.create({ data: { actorId, businessId, action: 'CUSTOMER_BOOKING_RESTRICTION_REPLAY', entityType: 'CustomerBookingPolicy', entityId: current.id, metadata: { before: encode(current), after: null } } });
    return null;
  }
  const data = { startsAt: state.startsAt, endsAt: state.endsAt, triggerEventId: state.triggerEventId, reason: MANAGED_REASON };
  if (current && +current.startsAt === +data.startsAt && +current.endsAt === +data.endsAt && current.triggerEventId === data.triggerEventId) return current;
  const policy = await tx.customerBookingPolicy.upsert({ where, create: { customerId, businessId, ...data }, update: data });
  await tx.auditLog.create({ data: { actorId, businessId, action: 'CUSTOMER_BOOKING_RESTRICTION_UPDATE', entityType: 'CustomerBookingPolicy', entityId: policy.id, metadata: { before: encode(current), after: encode(policy) } } });
  return policy;
}
const VOID_CAUSES = ['OWNERSHIP_ERROR', 'DUPLICATE', 'INVALID_BOOKING_STATE', 'BUSINESS_RULE_ERROR'] as const;
// Trusted salon transition only: caller authorizes the live scoped actor and
// owns ordered Customer/Business/Branch/Staff/Booking locks in this transaction.
export async function recordNoShowViolation(tx: Prisma.TransactionClient, bookingId: string, actorId: string, now: Date) {
  await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
  const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { branch: { select: { businessId: true } } } });
  if (!booking) throw new NotFoundException('Booking not found');
  const policy = await tx.branchBookingPolicy.findUnique({ where: { branchId: booking.branchId } });
  const graceMinutes = policy?.noShowGraceMinutes ?? DEFAULT_POLICY.noShowGraceMinutes;
  if (booking.status !== 'NO_SHOW' || !Number.isFinite(+now) || +now < +booking.startAt + graceMinutes * 60000) throw new ConflictException('No-show is not effective');
  const existing = await tx.bookingViolationEvent.findFirst({ where: { bookingId, voidedAt: null }, select: { id: true, type: true,
    sourceRequest: { select: { bookingId: true, requestType: true, status: true, expiresAt: true } } } });
  if (existing) {
    if (existing.type === 'NO_SHOW') return { id: existing.id };
    const request = existing.sourceRequest;
    // An expired late-cancellation request does not cancel its booking. The
    // salon may record the actual absence while retaining its one-point event,
    // without adding a second penalty or replaying/changing that event's date.
    // Treat due PENDING requests as expired even if the expiry worker lags;
    // the surrounding transition atomically expires their persisted state.
    if (existing.type === 'LATE_CANCELLATION' && request?.bookingId === bookingId && request.requestType === 'CANCEL'
      && (request.status === 'EXPIRED' || request.status === 'PENDING' && +request.expiresAt <= +now)) return { id: existing.id };
    throw new ConflictException('Booking already has an effective violation');
  }
  const event = await tx.bookingViolationEvent.create({ data: { bookingId, customerId: booking.customerId, businessId: booking.branch.businessId, type: 'NO_SHOW', points: 2, occurredAt: now, recordedById: actorId }, select: { id: true } });
  await tx.auditLog.create({ data: { actorId, businessId: booking.branch.businessId, branchId: booking.branchId, action: 'BOOKING_VIOLATION_RECORDED', entityType: 'BookingViolationEvent', entityId: event.id,
    metadata: { bookingId, type: 'NO_SHOW', points: 2, scheduledStartAt: booking.startAt.toISOString(), graceMinutes } } });
  await refreshBookingRestriction(tx, booking.customerId, booking.branch.businessId, actorId, now);
  return event;
}
// Internal correction only. Caller establishes invalidity, authorizes correcting
// actor and owns ordered Customer/Business/Booking locks; no public waiver API.
export async function voidInvalidBookingViolation(tx: Prisma.TransactionClient, eventId: string, actorId: string, cause: typeof VOID_CAUSES[number], evidence: string, now = new Date()) {
  if (!VOID_CAUSES.includes(cause) || typeof evidence !== 'string' || evidence.trim().length < 10 || evidence.trim().length > 1000 || !Number.isFinite(+now)) throw new ConflictException('Validated correction evidence is required');
  await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
  await tx.$queryRaw`SELECT id FROM booking_violation_events WHERE id=${eventId}::uuid FOR UPDATE`;
  const event = await tx.bookingViolationEvent.findUnique({ where: { id: eventId } });
  if (!event || event.voidedAt) throw new ConflictException('Violation is absent or already corrected');
  await tx.bookingViolationEvent.update({ where: { id: event.id }, data: { voidedAt: now, voidedById: actorId, voidReason: cause + ': ' + evidence.trim() } });
  await refreshBookingRestriction(tx, event.customerId, event.businessId, actorId, now);
  await tx.auditLog.create({ data: { actorId, businessId: event.businessId, action: 'BOOKING_VIOLATION_VOID', entityType: 'BookingViolationEvent', entityId: event.id,
    metadata: { bookingId: event.bookingId, type: event.type, points: event.points, cause, evidence: evidence.trim(), occurredAt: event.occurredAt.toISOString(), voidedAt: now.toISOString() } } });
  return { id: event.id, voidedAt: now };
}
// Caller owns Customer/Business/Branch/Booking locks inside a Serializable tx.
// Only a committed real Customer CANCEL request can produce this event.
export async function recordLateCancellationRequest(tx: Prisma.TransactionClient, requestId: string, actorId: string, now: Date) {
  await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
  const request = await tx.appointmentChangeRequest.findUnique({ where: { id: requestId }, include: { booking: { include: { customer: { select: { userId: true } }, branch: { select: { businessId: true } } } } } });
  if (!request) throw new NotFoundException('Change request not found');
  const booking = request.booking;
  if (request.requestedById !== actorId || booking.customer.userId !== actorId) throw new ForbiddenException('Customer request required');
  if (request.requestType !== 'CANCEL' || request.status !== 'PENDING' || +request.expiresAt <= +now || !['PENDING', 'CONFIRMED'].includes(booking.status)) throw new ConflictException('Cancellation request is not effective');
  if (booking.status === 'PENDING' && (!booking.pendingExpiresAt || +booking.pendingExpiresAt <= +now)) throw new ConflictException('Pending booking hold has expired');
  const policy = await tx.branchBookingPolicy.findUnique({ where: { branchId: booking.branchId } });
  const remaining = +booking.startAt - +now;
  if (remaining <= 0) throw new ConflictException('Appointment has started');
  if (remaining >= await purchasedCancellationHours(tx, booking.id, policy?.cancellationHours ?? DEFAULT_POLICY.cancellationHours) * 3600000) return null;
  const existing = await tx.bookingViolationEvent.findFirst({ where: { bookingId: booking.id, type: 'LATE_CANCELLATION', voidedAt: null }, select: { id: true } });
  if (existing) return existing;
  const event = await tx.bookingViolationEvent.create({ data: { type: 'LATE_CANCELLATION', points: 1, occurredAt: now,
    bookingId: booking.id, customerId: booking.customerId, businessId: booking.branch.businessId, recordedById: actorId, sourceRequestId: request.id }, select: { id: true } });
  await tx.auditLog.create({ data: { actorId, businessId: booking.branch.businessId, branchId: booking.branchId, action: 'BOOKING_VIOLATION_RECORDED', entityType: 'BookingViolationEvent', entityId: event.id,
    metadata: { bookingId: booking.id, requestId: request.id, type: 'LATE_CANCELLATION', points: 1 } } });
  await refreshBookingRestriction(tx, booking.customerId, booking.branch.businessId, actorId, now);
  return event;
}
