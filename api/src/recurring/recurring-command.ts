import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { bookingCommandIdentity } from '../bookings/booking-command.js';
import { expandRecurrence } from './recurrence-schedule.js';
import type { RecurringPreviewInput } from './recurring.service.js';
import { validateSelections } from '../bookings/booking-selection.js';
export function recurringSelections(input: RecurringPreviewInput) {
  const selections = validateSelections(input.selections);
  if (input.staffMode === 'SAME_STAFF') {
    if (typeof input.staffId !== 'string' || !isUUID(input.staffId) || selections.some(s => s.staffId && s.staffId !== input.staffId!.toLowerCase())) throw new BadRequestException('SAME_STAFF requires one matching preferred staff');
    return selections.map(s => ({ ...s, staffId: input.staffId!.toLowerCase() }));
  }
  if (input.staffMode !== 'ANY_AVAILABLE' || input.staffId !== undefined || selections.some(s => s.staffId !== undefined)) throw new BadRequestException('ANY_AVAILABLE cannot fix a staff resource');
  return selections;
}
export function recurringCommandIdentity(actorId: string, key: unknown, raw: unknown) {
  const fields = new Set(['branchId', 'selections', 'staffMode', 'staffId', 'frequency', 'startDate', 'preferredTime', 'occurrenceCount', 'endDate', 'contact', 'note', 'violationAcknowledged', 'promotionCode', 'depositQuote', 'bookingQuote']);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !fields.has(k))) throw new BadRequestException('Invalid recurring fields');
  const value = raw as RecurringPreviewInput & { contact: unknown; note?: unknown; violationAcknowledged?: unknown; depositQuote?: unknown; bookingQuote?: unknown };
  if (typeof value.startDate !== 'string' || typeof value.preferredTime !== 'string' || (value.staffId !== undefined && (typeof value.staffId !== 'string' || !isUUID(value.staffId)))) throw new BadRequestException('Invalid recurring calendar or staff');
  const calendar = expandRecurrence(value.startDate, value.preferredTime, value.frequency, value.occurrenceCount, value.endDate), selections = recurringSelections(value);
  const base = bookingCommandIdentity(actorId, key, { branchId: value.branchId, startAt: calendar.starts[0].toISOString(), selections, contact: value.contact, note: value.note, ...(value.bookingQuote === undefined ? {} : { bookingQuote: value.bookingQuote }), ...(value.depositQuote === undefined ? {} : {depositQuote:value.depositQuote}), ...(value.promotionCode === undefined ? {} : { promotionCode: value.promotionCode }),
    ...(value.violationAcknowledged === undefined ? {} : { violationAcknowledged: value.violationAcknowledged }) });
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const canonical = { version: 1, operation: 'RECURRING_CREATE', bookingFingerprint: base.requestFingerprint, frequency: value.frequency, staffMode: value.staffMode,
    staffId: value.staffId?.toLowerCase() ?? null, startDate: value.startDate, preferredMinute: calendar.preferredMinute, occurrenceCount: value.occurrenceCount, endDate: value.endDate ?? null };
  return { input: base.input, calendar, frequency: value.frequency, staffMode: value.staffMode, staffId: value.staffId?.toLowerCase() ?? null,
    keyHash: hash('beautybook:recurring:create:v1\0' + actorId.toLowerCase() + '\0' + key), requestFingerprint: hash(JSON.stringify(canonical)) };
}
export async function readRecurringCommand(tx: Prisma.TransactionClient, actor: Actor, identity: { keyHash: string; requestFingerprint: string }) {
  const plan = await tx.recurringBookingPlan.findUnique({ where: { commandActorId_keyHash: { commandActorId: actor.userId, keyHash: identity.keyHash } },
    select: { id: true, customerId: true, occurrenceCount: true, resultVersion: true, requestFingerprint: true,
      booking_recurringPlan: { take: 13, orderBy: { occurrenceOrdinal: 'asc' }, select: { id: true, occurrenceOrdinal: true } } } });
  if (!plan) return null;
  if (plan.customerId !== actor.customerId) throw new ForbiddenException('Recurring command access denied');
  if (plan.requestFingerprint !== identity.requestFingerprint) throw new ConflictException('Idempotency-Key payload differs');
  if (plan.booking_recurringPlan.length !== plan.occurrenceCount || plan.booking_recurringPlan.some((b, i) => b.occurrenceOrdinal !== i)) throw new ConflictException('Recurring receipt is unavailable');
  return { id: plan.id, resultVersion: plan.resultVersion, occurrences: plan.booking_recurringPlan.map(b => ({ ordinal: b.occurrenceOrdinal!, bookingId: b.id })) };
}
