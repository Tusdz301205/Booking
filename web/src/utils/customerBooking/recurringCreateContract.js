// Selectively adapted from Mobile pure recurring contract; CW-T006A.
import { catalogId, integer, invalidCatalog, record } from "./catalogContract.js";
import { recurringPreviewInput } from "./recurringPreviewContract.js";
import { recurringCalendar } from "./recurringCalendar.js";
import { bookingCreateInput } from "./bookingCreateContract.js";
function recurringCreateInput(value) {
  try {
    const row = record(value), { contact, note, violationAcknowledged, depositQuote, bookingQuote, ...recurrence } = row;
    const input = recurringPreviewInput(recurrence), calendar = recurringCalendar({
      frequency: input.frequency,
      startDate: input.startDate,
      preferredTime: input.preferredTime,
      occurrenceCount: input.occurrenceCount,
      ...input.endDate === void 0 ? {} : { endDate: input.endDate }
    });
    const booking = bookingCreateInput({ ...(bookingQuote === undefined ? {} : {bookingQuote}), ...(depositQuote === undefined ? {} : {depositQuote}),
      branchId: input.branchId,
      selections: input.selections,
      startAt: calendar.starts[0],
      contact,
      note,
      ...violationAcknowledged === void 0 ? {} : { violationAcknowledged }
    });
    return Object.freeze({
      ...input,
      ...(booking.bookingQuote === undefined ? {} : {bookingQuote:booking.bookingQuote}), ...(booking.depositQuote === undefined ? {} : {depositQuote:booking.depositQuote}), contact: booking.contact,
      note: booking.note,
      ...booking.violationAcknowledged === void 0 ? {} : { violationAcknowledged: booking.violationAcknowledged }
    });
  } catch {
    return invalidCatalog(400);
  }
}
function recurringCreateReceipt(value, expectedCount) {
  const row = record(value), count = integer(expectedCount, 1, 12);
  if (!Array.isArray(row.occurrences) || row.occurrences.length !== count) invalidCatalog();
  const occurrences = Object.freeze(Array.from(row.occurrences, (value2, ordinal) => {
    const item = record(value2);
    if (item.ordinal !== ordinal) invalidCatalog();
    return Object.freeze({ ordinal, bookingId: catalogId(item.bookingId) });
  }));
  if (new Set(occurrences.map((item) => item.bookingId)).size !== count) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), resultVersion: integer(row.resultVersion, 1, 2147483647), occurrences });
}
export {
  recurringCreateInput,
  recurringCreateReceipt
};
