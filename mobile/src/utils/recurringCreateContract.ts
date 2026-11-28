import type { CapturedRecurringCreateInput, RecurringCreateReceipt } from '../types/recurringCreate';
import { catalogId, integer, invalidCatalog, record } from './catalogContract';
import { recurringPreviewInput } from './recurringPreviewContract';
import { recurringCalendar } from './recurringCalendar';
import { bookingCreateInput } from './bookingCreateContract';

export function recurringCreateInput(value: unknown): CapturedRecurringCreateInput {
  try {
    const row = record(value), { contact, note, violationAcknowledged, depositQuote, bookingQuote, ...recurrence } = row;
    const input = recurringPreviewInput(recurrence), calendar = recurringCalendar({ frequency: input.frequency, startDate: input.startDate, preferredTime: input.preferredTime,
      occurrenceCount: input.occurrenceCount, ...(input.endDate === undefined ? {} : { endDate: input.endDate }) });
    // Reuse the real Booking contact/note/ack rules without sending a Booking.
    const booking = bookingCreateInput({ ...(bookingQuote === undefined ? {} : {bookingQuote}), ...(depositQuote === undefined ? {} : {depositQuote}), branchId: input.branchId, selections: input.selections, startAt: calendar.starts[0], contact, note,
      ...(violationAcknowledged === undefined ? {} : { violationAcknowledged }) });
    return Object.freeze({ ...input, ...(booking.bookingQuote === undefined ? {} : {bookingQuote:booking.bookingQuote}), ...(booking.depositQuote === undefined ? {} : {depositQuote:booking.depositQuote}), contact: booking.contact, note: booking.note,
      ...(booking.violationAcknowledged === undefined ? {} : { violationAcknowledged: booking.violationAcknowledged }) });
  } catch { return invalidCatalog(400); }
}
export function recurringCreateReceipt(value: unknown, expectedCount: number): RecurringCreateReceipt {
  const row = record(value), count = integer(expectedCount, 1, 12);
  if (!Array.isArray(row.occurrences) || row.occurrences.length !== count) invalidCatalog();
  const occurrences = Object.freeze(Array.from(row.occurrences, (value, ordinal) => {
    const item = record(value);
    if (item.ordinal !== ordinal) invalidCatalog();
    return Object.freeze({ ordinal, bookingId: catalogId(item.bookingId) });
  }));
  if (new Set(occurrences.map(item => item.bookingId)).size !== count) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), resultVersion: integer(row.resultVersion, 1, 2147483647), occurrences });
}
