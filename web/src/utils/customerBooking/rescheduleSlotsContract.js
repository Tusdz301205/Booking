// Selectively adapted from Mobile pure own change/reschedule contract; CW-T006E.
function purchasedBookingDetail(value) {
  const row = record(value);
  catalogId(row.id);
  integer(row.version, 0, 2147483646);
  instant(row.startAt);
  instant(row.endAt);
  if (!Array.isArray(row.items) || row.items.length < 1 || row.items.length > 100) invalidCatalog();
  let group = -1, ordinal = -1;
  for (const source of row.items) {
    const unit = record(source);
    catalogId(unit.staffId);
    integer(unit.durationSnapshot, 1, 1440);
    instant(unit.startAt);
    instant(unit.endAt);
    const order = integer(unit.selectionOrder, 0, 99), next = integer(unit.unitOrdinal, 0, 99);
    if (order !== group) {
      if (order !== group + 1 || next !== 0) invalidCatalog();
      group = order;
      ordinal = -1;
    }
    if (next !== ordinal + 1) invalidCatalog();
    ordinal = next;
    if (Date.parse(String(unit.endAt)) - Date.parse(String(unit.startAt)) !== Number(unit.durationSnapshot) * 6e4) invalidCatalog();
  }
  return row;
}
import { catalogId, integer, invalidCatalog, record, requiredText } from "./catalogContract.js";
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
const MINUTE = 6e4, DAY = 864e5;
const changed = () => {
  throw new ApiError("L\u1ECBch h\u1EB9n ho\u1EB7c ph\xE2n c\xF4ng \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng t\u1EA3i l\u1EA1i l\u1ECBch h\u1EB9n tr\u01B0\u1EDBc khi ch\u1ECDn gi\u1EDD m\u1EDBi.", 409);
};
const instant = (value) => {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
function rescheduleSlotsQuery(value) {
  try {
    const row = record(value);
    if (Object.keys(row).some((key) => !["date", "expectedBookingVersion"].includes(key)) || typeof row.date !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date + "T00:00:00.000Z")) || (/* @__PURE__ */ new Date(row.date + "T00:00:00.000Z")).toISOString().slice(0, 10) !== row.date) invalidCatalog(400);
    return Object.freeze({ date: row.date, expectedBookingVersion: integer(row.expectedBookingVersion, 0, 2147483646) });
  } catch {
    return invalidCatalog(400);
  }
}
function rescheduleSlotsProof(value) {
  try {
    const booking = purchasedBookingDetail(value), version = integer(booking.version, 0, 2147483646);
    const units = booking.items.map((item) => Object.freeze({
      selectionOrder: item.selectionOrder,
      unitOrdinal: item.unitOrdinal,
      staffId: item.staffId,
      durationMinutes: item.durationSnapshot
    }));
    const durationMinutes = integer(units.reduce((sum, item) => sum + item.durationMinutes, 0), 1, 1440);
    let cursor = Date.parse(booking.startAt);
    for (const item of booking.items) {
      if (Date.parse(item.startAt) !== cursor) changed();
      cursor = Date.parse(item.endAt);
    }
    if (cursor !== Date.parse(booking.endAt)) changed();
    return Object.freeze({ id: booking.id, version, startAt: instant(booking.startAt), durationMinutes, units: Object.freeze(units) });
  } catch {
    return changed();
  }
}
function ownRescheduleSlots(value, input, proof) {
  const row = record(value), bookingId = catalogId(row.bookingId), bookingVersion = integer(row.bookingVersion, 0, 2147483646);
  if (bookingId !== proof.id || bookingVersion !== proof.version || bookingVersion !== input.expectedBookingVersion) changed();
  const serverNow = instant(row.serverNow), durationMinutes = integer(row.durationMinutes, 1, 1440);
  if (durationMinutes !== proof.durationMinutes) changed();
  if (row.date !== input.date || row.timezone !== "Asia/Ho_Chi_Minh" || row.slotStepMinutes !== 30 || !Array.isArray(row.slots) || row.slots.length > 48) invalidCatalog();
  const dayStart = Date.parse(input.date + "T00:00:00+07:00"), names = /* @__PURE__ */ new Map();
  let firstStart, previous = -Infinity;
  const slots = row.slots.map((value2) => {
    const slot = record(value2), start = instant(slot.start), end = instant(slot.end), begin = Date.parse(start), finish = Date.parse(end);
    if (begin <= Date.parse(serverNow) || begin < dayStart || begin >= dayStart + DAY || finish > dayStart + DAY || start === proof.startAt || begin % MINUTE !== 0 || finish - begin !== durationMinutes * MINUTE || begin <= previous) invalidCatalog();
    firstStart ??= begin;
    if ((begin - firstStart) % (30 * MINUTE) !== 0) invalidCatalog();
    previous = begin;
    if (!Array.isArray(slot.assignments) || slot.assignments.length < 1 || slot.assignments.length > 100) invalidCatalog();
    if (slot.assignments.length !== proof.units.length) changed();
    let cursor = begin;
    const assignments = slot.assignments.map((value3, index) => {
      const assignment = record(value3), unit = proof.units[index], selectionOrder = integer(assignment.selectionOrder, 0, 99), unitOrdinal = integer(assignment.unitOrdinal, 0, 99);
      const staffId2 = catalogId(assignment.staffId), staffName2 = requiredText(assignment.staffName, 160), start2 = instant(assignment.start), end2 = instant(assignment.end);
      if (selectionOrder !== unit.selectionOrder || unitOrdinal !== unit.unitOrdinal || staffId2 !== unit.staffId) changed();
      if (Date.parse(start2) !== cursor || Date.parse(end2) - cursor !== unit.durationMinutes * MINUTE) invalidCatalog();
      cursor = Date.parse(end2);
      if (names.has(staffId2) && names.get(staffId2) !== staffName2) invalidCatalog();
      names.set(staffId2, staffName2);
      return Object.freeze({ selectionOrder, unitOrdinal, staffId: staffId2, staffName: staffName2, start: start2, end: end2 });
    });
    if (cursor !== finish) invalidCatalog();
    const same = assignments.every((item) => item.staffId === assignments[0].staffId), staffId = slot.staffId === null ? null : catalogId(slot.staffId), staffName = slot.staffName === null ? null : requiredText(slot.staffName, 160);
    if (same ? staffId !== assignments[0].staffId || staffName !== assignments[0].staffName : staffId !== null || staffName !== null) invalidCatalog();
    return Object.freeze({ start, end, staffId, staffName, assignments: Object.freeze(assignments) });
  });
  if(row.lateReschedule!==undefined&&typeof row.lateReschedule!=='boolean')invalidCatalog();
  return Object.freeze({ lateReschedule:row.lateReschedule===true,rescheduleDeadlineAt:row.rescheduleDeadlineAt==null?null:instant(row.rescheduleDeadlineAt),bookingId, bookingVersion, date: input.date, timezone: "Asia/Ho_Chi_Minh", serverNow, durationMinutes, slotStepMinutes: 30, slots: Object.freeze(slots) });
}
export {
  ownRescheduleSlots,
  rescheduleSlotsProof,
  rescheduleSlotsQuery
};
