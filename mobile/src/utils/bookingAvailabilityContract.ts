import type { BookingAvailabilityInput, PublicBookingAvailability } from '../types/bookingAvailability';
import type { PricePreviewItem, PublicPricePreview } from '../types/pricePreview';
import { catalogId, integer, invalidCatalog, record, requiredText } from './catalogContract';
import { pricePreviewInput, publicPricePreview } from './pricePreviewContract';
import { ApiError } from './requestError';

const MINUTE = 60000, DAY = 86400000;
const changed = (): never => { throw new ApiError('Dịch vụ hoặc thời lượng đã thay đổi. Vui lòng cập nhật giá và giờ trống.', 409); };
const instant = (value: unknown): string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
export function bookingAvailabilityInput(value: unknown): BookingAvailabilityInput {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['branchId', 'selections', 'date', 'promotionCode'].includes(key)) || typeof row.date !== 'string'
      || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date + 'T00:00:00.000Z'))
      || new Date(row.date + 'T00:00:00.000Z').toISOString().slice(0, 10) !== row.date) invalidCatalog(400);
    return Object.freeze({ ...pricePreviewInput({ branchId: row.branchId, selections: row.selections }), date: row.date });
  } catch { return invalidCatalog(400); }
}
// Positional/duration compatibility only: the slot response omits Service IDs and cannot prove
// unseen recipe changes across reads, qualification, a price hold or reservation.
export function bookingAvailabilityProof(input: BookingAvailabilityInput, value: unknown): PublicPricePreview {
  try { return publicPricePreview(value, input); } catch { return changed(); }
}
function requestedStaff(input: BookingAvailabilityInput, quote: PublicPricePreview) {
  const groups: PricePreviewItem[][] = [];
  for (const unit of quote.items) (groups[unit.selectionOrder] ??= []).push(unit);
  const result = new Map<number, string | undefined>(); let cursor = 0;
  // The069 parser has already proved contiguous groups and repeated recipes.
  for (const selection of input.selections) {
    let width = 1;
    if (selection.comboId !== undefined) while (cursor + width < groups.length && groups[cursor + width][0].comboId === selection.comboId
      && groups[cursor + width][0].serviceId !== groups[cursor][0].serviceId) width++;
    const end = cursor + (selection.comboId === undefined ? 1 : width * selection.quantity);
    while (cursor < end) result.set(cursor++, selection.staffId);
  }
  return result;
}
export function publicBookingAvailability(value: unknown, input: BookingAvailabilityInput, proof: PublicPricePreview): PublicBookingAvailability {
  const quote = bookingAvailabilityProof(input, proof), row = record(value), serverNow = instant(row.serverNow);
  if (row.date !== input.date || row.timezone !== 'Asia/Ho_Chi_Minh' || row.slotStepMinutes !== 30 || !Array.isArray(row.slots) || row.slots.length > 48) invalidCatalog();
  const durationMinutes = integer(row.durationMinutes, 1, 214748364700);
  if (durationMinutes !== quote.durationMinutes) changed();
  if (row.slots.length && durationMinutes > 1440) invalidCatalog();
  const dayStart = Date.parse(input.date + 'T00:00:00+07:00'), staff = requestedStaff(input, quote), names = new Map<string, string>();
  let firstStart: number | undefined, priorStart = -Infinity;
  const slots = row.slots.map(value => {
    const slot = record(value), start = instant(slot.start), end = instant(slot.end), begin = Date.parse(start), finish = Date.parse(end);
    if (begin <= Date.parse(serverNow) || begin < dayStart || begin >= dayStart + DAY || finish > dayStart + DAY
      || finish - begin !== durationMinutes * MINUTE || begin % MINUTE !== 0 || begin <= priorStart) invalidCatalog();
    firstStart ??= begin;
    if ((begin - firstStart) % (30 * MINUTE) !== 0) invalidCatalog();
    priorStart = begin;
    if (!Array.isArray(slot.assignments) || slot.assignments.length < 1 || slot.assignments.length > 100) invalidCatalog();
    if (slot.assignments.length !== quote.items.length) changed();
    let cursor = begin;
    const assignments = slot.assignments.map((value, index) => {
      const item = record(value), unit = quote.items[index], selectionOrder = integer(item.selectionOrder, 0, 99), unitOrdinal = integer(item.unitOrdinal, 0, 99);
      const staffId = catalogId(item.staffId), staffName = requiredText(item.staffName, 160), start = instant(item.start), end = instant(item.end);
      if (selectionOrder !== unit.selectionOrder || unitOrdinal !== unit.unitOrdinal || Date.parse(start) !== cursor) invalidCatalog();
      if (Date.parse(end) - cursor !== unit.durationSnapshot * MINUTE) changed();
      cursor = Date.parse(end);
      if (staff.get(selectionOrder) !== undefined && staff.get(selectionOrder) !== staffId || names.has(staffId) && names.get(staffId) !== staffName) invalidCatalog();
      names.set(staffId, staffName);
      return Object.freeze({ selectionOrder, unitOrdinal, staffId, staffName, start, end });
    });
    if (cursor !== finish) invalidCatalog();
    const one = assignments.every(item => item.staffId === assignments[0].staffId);
    const staffId = slot.staffId === null ? null : catalogId(slot.staffId), staffName = slot.staffName === null ? null : requiredText(slot.staffName, 160);
    if (one ? staffId !== assignments[0].staffId || staffName !== assignments[0].staffName : staffId !== null || staffName !== null) invalidCatalog();
    return Object.freeze({ start, end, staffId, staffName, assignments: Object.freeze(assignments) });
  });
  return Object.freeze({ date: input.date, timezone: 'Asia/Ho_Chi_Minh', serverNow, durationMinutes, slotStepMinutes: 30, slots: Object.freeze(slots) });
}
