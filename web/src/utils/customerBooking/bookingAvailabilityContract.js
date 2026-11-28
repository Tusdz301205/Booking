// Selectively adapted from Mobile pure contract; no Mobile runtime imports. CW-T002A.
import { catalogId, integer, invalidCatalog, record, requiredText } from "./catalogContract.js";
import { pricePreviewInput, publicPricePreview } from "./pricePreviewContract.js";
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
const MINUTE = 6e4, DAY = 864e5;
const changed = () => {
  throw new ApiError("D\u1ECBch v\u1EE5 ho\u1EB7c th\u1EDDi l\u01B0\u1EE3ng \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng c\u1EADp nh\u1EADt gi\xE1 v\xE0 gi\u1EDD tr\u1ED1ng.", 409);
};
const instant = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
function bookingAvailabilityInput(value) {
  try {
    const row = record(value);
    if (Object.keys(row).some((key) => !["branchId", "selections", "date", "promotionCode"].includes(key)) || typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date + "T00:00:00.000Z")) || (/* @__PURE__ */ new Date(row.date + "T00:00:00.000Z")).toISOString().slice(0, 10) !== row.date) invalidCatalog(400);
    return Object.freeze({ ...pricePreviewInput({ branchId: row.branchId, selections: row.selections }), date: row.date });
  } catch {
    return invalidCatalog(400);
  }
}
function bookingAvailabilityProof(input, value) {
  try {
    return publicPricePreview(value, input);
  } catch {
    return changed();
  }
}
function requestedStaff(input, quote) {
  const groups = [];
  for (const unit of quote.items) (groups[unit.selectionOrder] ??= []).push(unit);
  const result = /* @__PURE__ */ new Map();
  let cursor = 0;
  for (const selection of input.selections) {
    let width = 1;
    if (selection.comboId !== void 0) while (cursor + width < groups.length && groups[cursor + width][0].comboId === selection.comboId && groups[cursor + width][0].serviceId !== groups[cursor][0].serviceId) width++;
    const end = cursor + (selection.comboId === void 0 ? 1 : width * selection.quantity);
    while (cursor < end) result.set(cursor++, selection.staffId);
  }
  return result;
}
function publicBookingAvailability(value, input, proof) {
  const quote = bookingAvailabilityProof(input, proof), row = record(value), serverNow = instant(row.serverNow);
  if (row.date !== input.date || row.timezone !== "Asia/Ho_Chi_Minh" || row.slotStepMinutes !== 30 || !Array.isArray(row.slots) || row.slots.length > 48) invalidCatalog();
  const durationMinutes = integer(row.durationMinutes, 1, 214748364700);
  if (durationMinutes !== quote.durationMinutes) changed();
  if (row.slots.length && durationMinutes > 1440) invalidCatalog();
  const dayStart = Date.parse(input.date + "T00:00:00+07:00"), staff = requestedStaff(input, quote), names = /* @__PURE__ */ new Map();
  let firstStart, priorStart = -Infinity;
  const slots = row.slots.map((value2) => {
    const slot = record(value2), start = instant(slot.start), end = instant(slot.end), begin = Date.parse(start), finish = Date.parse(end);
    if (begin <= Date.parse(serverNow) || begin < dayStart || begin >= dayStart + DAY || finish > dayStart + DAY || finish - begin !== durationMinutes * MINUTE || begin % MINUTE !== 0 || begin <= priorStart) invalidCatalog();
    firstStart ??= begin;
    if ((begin - firstStart) % (30 * MINUTE) !== 0) invalidCatalog();
    priorStart = begin;
    if (!Array.isArray(slot.assignments) || slot.assignments.length < 1 || slot.assignments.length > 100) invalidCatalog();
    if (slot.assignments.length !== quote.items.length) changed();
    let cursor = begin;
    const assignments = slot.assignments.map((value3, index) => {
      const item = record(value3), unit = quote.items[index], selectionOrder = integer(item.selectionOrder, 0, 99), unitOrdinal = integer(item.unitOrdinal, 0, 99);
      const staffId2 = catalogId(item.staffId), staffName2 = requiredText(item.staffName, 160), start2 = instant(item.start), end2 = instant(item.end);
      if (selectionOrder !== unit.selectionOrder || unitOrdinal !== unit.unitOrdinal || Date.parse(start2) !== cursor) invalidCatalog();
      if (Date.parse(end2) - cursor !== unit.durationSnapshot * MINUTE) changed();
      cursor = Date.parse(end2);
      if (staff.get(selectionOrder) !== void 0 && staff.get(selectionOrder) !== staffId2 || names.has(staffId2) && names.get(staffId2) !== staffName2) invalidCatalog();
      names.set(staffId2, staffName2);
      return Object.freeze({ selectionOrder, unitOrdinal, staffId: staffId2, staffName: staffName2, start: start2, end: end2 });
    });
    if (cursor !== finish) invalidCatalog();
    const one = assignments.every((item) => item.staffId === assignments[0].staffId);
    const staffId = slot.staffId === null ? null : catalogId(slot.staffId), staffName = slot.staffName === null ? null : requiredText(slot.staffName, 160);
    if (one ? staffId !== assignments[0].staffId || staffName !== assignments[0].staffName : staffId !== null || staffName !== null) invalidCatalog();
    return Object.freeze({ start, end, staffId, staffName, assignments: Object.freeze(assignments) });
  });
  return Object.freeze({ date: input.date, timezone: "Asia/Ho_Chi_Minh", serverNow, durationMinutes, slotStepMinutes: 30, slots: Object.freeze(slots) });
}
export {
  bookingAvailabilityInput,
  bookingAvailabilityProof,
  publicBookingAvailability
};
