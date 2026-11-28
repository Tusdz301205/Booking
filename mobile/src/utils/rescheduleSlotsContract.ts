import type { OwnRescheduleSlots, RescheduleSlotsProof, RescheduleSlotsQuery } from '../types/rescheduleSlots';
import type { PurchasedBookingUnit } from '../types/bookingHistory';
import { purchasedBookingDetail } from './bookingHistoryContract';
import { catalogId, integer, invalidCatalog, record, requiredText } from './catalogContract';
import { ApiError } from './requestError';

const MINUTE = 60000, DAY = 86400000;
const changed = (): never => { throw new ApiError('Lịch hẹn hoặc phân công đã thay đổi. Vui lòng tải lại lịch hẹn trước khi chọn giờ mới.', 409); };
const instant = (value: unknown): string => {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
export function rescheduleSlotsQuery(value: RescheduleSlotsQuery): RescheduleSlotsQuery {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['date', 'expectedBookingVersion'].includes(key)) || typeof row.date !== 'string'
      || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date + 'T00:00:00.000Z'))
      || new Date(row.date + 'T00:00:00.000Z').toISOString().slice(0, 10) !== row.date) invalidCatalog(400);
    return Object.freeze({ date: row.date, expectedBookingVersion: integer(row.expectedBookingVersion, 0, 2147483646) });
  } catch { return invalidCatalog(400); }
}
export function rescheduleSlotsProof(value: unknown): RescheduleSlotsProof {
  try {
    const booking = purchasedBookingDetail(value), version = integer(booking.version, 0, 2147483646);
    const units = (booking.items as readonly PurchasedBookingUnit[]).map(item => Object.freeze({ selectionOrder: item.selectionOrder, unitOrdinal: item.unitOrdinal,
      staffId: item.staffId, durationMinutes: item.durationSnapshot }));
    const durationMinutes = integer(units.reduce((sum, item) => sum + item.durationMinutes, 0), 1, 1440);
    let cursor = Date.parse(booking.startAt);
    for (const item of booking.items as readonly PurchasedBookingUnit[]) {
      if (Date.parse(item.startAt) !== cursor) changed();
      cursor = Date.parse(item.endAt);
    }
    if (cursor !== Date.parse(booking.endAt)) changed();
    return Object.freeze({ id: booking.id, version, startAt: instant(booking.startAt), durationMinutes, units: Object.freeze(units) });
  } catch { return changed(); }
}
// A captured owned receipt correlates positions/durations/Staff only. It is not
// permission to mutate, an availability hold, or proof of an approved request.
export function ownRescheduleSlots(value: unknown, input: RescheduleSlotsQuery, proof: RescheduleSlotsProof): OwnRescheduleSlots {
  const row = record(value), bookingId = catalogId(row.bookingId), bookingVersion = integer(row.bookingVersion, 0, 2147483646);
  if (bookingId !== proof.id || bookingVersion !== proof.version || bookingVersion !== input.expectedBookingVersion) changed();
  const serverNow = instant(row.serverNow), durationMinutes = integer(row.durationMinutes, 1, 1440);
  if (durationMinutes !== proof.durationMinutes) changed();
  if (row.date !== input.date || row.timezone !== 'Asia/Ho_Chi_Minh' || row.slotStepMinutes !== 30 || !Array.isArray(row.slots) || row.slots.length > 48) invalidCatalog();
  const dayStart = Date.parse(input.date + 'T00:00:00+07:00'), names = new Map<string, string>(); let firstStart: number | undefined, previous = -Infinity;
  const slots = row.slots.map(value => {
    const slot = record(value), start = instant(slot.start), end = instant(slot.end), begin = Date.parse(start), finish = Date.parse(end);
    if (begin <= Date.parse(serverNow) || begin < dayStart || begin >= dayStart + DAY || finish > dayStart + DAY || start === proof.startAt
      || begin % MINUTE !== 0 || finish - begin !== durationMinutes * MINUTE || begin <= previous) invalidCatalog();
    firstStart ??= begin; if ((begin - firstStart) % (30 * MINUTE) !== 0) invalidCatalog(); previous = begin;
    if (!Array.isArray(slot.assignments) || slot.assignments.length < 1 || slot.assignments.length > 100) invalidCatalog();
    if (slot.assignments.length !== proof.units.length) changed(); let cursor = begin;
    const assignments = slot.assignments.map((value, index) => {
      const assignment = record(value), unit = proof.units[index], selectionOrder = integer(assignment.selectionOrder, 0, 99), unitOrdinal = integer(assignment.unitOrdinal, 0, 99);
      const staffId = catalogId(assignment.staffId), staffName = requiredText(assignment.staffName, 160), start = instant(assignment.start), end = instant(assignment.end);
      if (selectionOrder !== unit.selectionOrder || unitOrdinal !== unit.unitOrdinal || staffId !== unit.staffId) changed();
      if (Date.parse(start) !== cursor || Date.parse(end) - cursor !== unit.durationMinutes * MINUTE) invalidCatalog(); cursor = Date.parse(end);
      if (names.has(staffId) && names.get(staffId) !== staffName) invalidCatalog(); names.set(staffId, staffName);
      return Object.freeze({ selectionOrder, unitOrdinal, staffId, staffName, start, end });
    });
    if (cursor !== finish) invalidCatalog();
    const same = assignments.every(item => item.staffId === assignments[0].staffId), staffId = slot.staffId === null ? null : catalogId(slot.staffId), staffName = slot.staffName === null ? null : requiredText(slot.staffName, 160);
    if (same ? staffId !== assignments[0].staffId || staffName !== assignments[0].staffName : staffId !== null || staffName !== null) invalidCatalog();
    return Object.freeze({ start, end, staffId, staffName, assignments: Object.freeze(assignments) });
  });
  if(row.lateReschedule!==undefined&&typeof row.lateReschedule!=='boolean')invalidCatalog();
  return Object.freeze({lateReschedule:row.lateReschedule===true,rescheduleDeadlineAt:row.rescheduleDeadlineAt==null?null:instant(row.rescheduleDeadlineAt), bookingId, bookingVersion, date: input.date, timezone: 'Asia/Ho_Chi_Minh', serverNow, durationMinutes, slotStepMinutes: 30, slots: Object.freeze(slots) });
}
