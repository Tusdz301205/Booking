import { createBookingDeposit } from '../payments/deposit-core.js';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { PolicyValues } from '../branches/branch-policy.service.js';
import type { CanonicalBookingInput } from './booking-command.js';
import type { priceStandaloneUnits } from './booking-pricing.js';
import { addBookingMinutes } from './bookings.validation.js';
import { enqueueBookingCreated } from './booking-created-outbox.js';
import { snapshotBookingLocation } from '../branches/branch-location.js';
interface BookingAggregateInput {
  actorId: string; customerId: string; branch: { id: string; businessId: string; ownerUserId: string };
  identity: Pick<Prisma.BookingUncheckedCreateInput, 'commandActorId' | 'keyHash' | 'requestFingerprint' | 'recurringPlanId' | 'occurrenceOrdinal' | 'comboId'>;
  startAt: Date; endAt: Date; now: Date; note: string | null; contact: CanonicalBookingInput['contact'];
  prices: ReturnType<typeof priceStandaloneUnits>; assignments: { staffId: string; start: string; end: string }[];
  acceptedDepositQuote?: string; policy: Pick<PolicyValues, 'confirmationMode' | 'pendingHoldMinutes'> & { cancellationHours?: number }; warning?: { score: number; windowDays: number };
}
// Trusted writer only. Caller owns authorization, ordered locks, fresh time,
// capacity/caps/overlap/pricing checks and the outer Serializable transaction.
// No nested transaction: recurring can seal every occurrence before one COMMIT.
export async function writeBookingAggregate(tx: Prisma.TransactionClient, input: BookingAggregateInput) {
  const { actorId, customerId, branch, startAt, endAt, now, prices, policy } = input;
  if (!prices.items.length || prices.items.length !== input.assignments.length) throw new BadRequestException('Every purchased unit needs a validated assignment');
  // All single/recurring callers already own the Branch lock. Read its live
  // location inside that transaction rather than trusting request/catalog data.
  const location = await tx.branch.findUnique({ where: { id: branch.id }, select: { address: true, wardId: true, districtId: true } });
  if (!location) throw new NotFoundException('Branch location not found');
  const booking = await tx.booking.create({ data: { bookingCode: 'BB-' + randomUUID(), customerId, branchId: branch.id,
    branchLocationSnapshot: snapshotBookingLocation(location),
    commandActorId: input.identity.commandActorId, keyHash: input.identity.keyHash, requestFingerprint: input.identity.requestFingerprint,
    recurringPlanId: input.identity.recurringPlanId, occurrenceOrdinal: input.identity.occurrenceOrdinal, comboId: input.identity.comboId,
    startAt, endAt, pendingExpiresAt: addBookingMinutes(now, policy.pendingHoldMinutes), note: input.note,
    totalOriginalAmount: prices.totalOriginalAmount, totalDiscountAmount: prices.totalDiscountAmount, totalEstimatedAmount: prices.totalEstimatedAmount } });
  if (input.warning) await tx.auditLog.create({ data: { actorId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_WARNING_ACKNOWLEDGED', entityType: 'Booking', entityId: booking.id,
    metadata: { customerId, score: input.warning.score, windowDays: input.warning.windowDays, acknowledged: true, observedAt: now.toISOString() } } });
  for (const [index, item] of prices.items.entries()) {
    const assignment = input.assignments[index];
    await tx.bookingService.create({ data: { ...item, bookingId: booking.id, staffId: assignment.staffId, startAt: new Date(assignment.start), endAt: new Date(assignment.end) } });
  }
  await tx.bookingContact.create({ data: { ...input.contact, bookingId: booking.id } });
  const deposit = await createBookingDeposit(tx, { bookingId: booking.id, customerId, actorId, businessId: branch.businessId, branchId: branch.id, total: prices.totalEstimatedAmount, cancellationHours: policy.cancellationHours ?? 2, confirmationMode: policy.confirmationMode, pendingHoldMinutes: policy.pendingHoldMinutes, now, startAt, acceptedQuote: input.acceptedDepositQuote });
  if (deposit) await tx.booking.update({ where: { id: booking.id }, data: { pendingExpiresAt: deposit.expiresAt } });
  // Initial history seals membership and follows every item/contact.
  await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, actorId, toStatus: 'PENDING', occurredAt: now } });
  const confirmed = policy.confirmationMode === 'AUTO' && (!deposit || deposit.fundingSource === 'SIMULATED_WALLET');
  if (confirmed) {
    await tx.booking.update({ where: { id: booking.id }, data: { status: 'CONFIRMED', pendingExpiresAt: null, version: { increment: 1 } } });
    await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, fromStatus: 'PENDING', toStatus: 'CONFIRMED', reason: 'AUTO_CONFIRMATION_POLICY', occurredAt: now } });
  }
  await tx.auditLog.create({ data: { actorId, businessId: branch.businessId, branchId: branch.id, action: 'BOOKING_CREATE', entityType: 'Booking', entityId: booking.id, metadata: { confirmationMode: policy.confirmationMode } } });
  await enqueueBookingCreated(tx, { id: booking.id, businessId: branch.businessId, branchId: branch.id, ownerUserId: branch.ownerUserId, customerUserId: actorId, confirmed, now });
  return booking;
}
