// Selectively adapted from Mobile pure recurring contract; CW-T006A.
import { catalogId, integer, invalidCatalog, record } from "./catalogContract.js";
import { pricePreviewInput, publicPricePreview } from "./pricePreviewContract.js";
import { publicBookingAvailability } from "./bookingAvailabilityContract.js";
import { recurringCalendar } from "./recurringCalendar.js";
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
const conflicts = ["TIME_POLICY", "BRANCH_WINDOW", "STAFF_UNAVAILABLE", "CUSTOMER_OVERLAP"];
const blockers = ["CUSTOMER_RESTRICTED", "WARNING_ACKNOWLEDGMENT_REQUIRED", "FUTURE_BOOKING_LIMIT", "PENDING_BOOKING_LIMIT"];
const instant = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
function recurringPreviewInput(value) {
  try {
    const row = record(value);
    if (Object.keys(row).some((key) => !["branchId", "selections", "frequency", "startDate", "preferredTime", "occurrenceCount", "endDate", "staffMode", "staffId", "promotionCode"].includes(key))) invalidCatalog(400);
    const calendar = recurringCalendar({
      frequency: row.frequency,
      startDate: row.startDate,
      preferredTime: row.preferredTime,
      occurrenceCount: row.occurrenceCount,
      ...row.endDate === void 0 ? {} : { endDate: row.endDate }
    });
    const recipe = pricePreviewInput({ branchId: row.branchId, selections: row.selections, ...(row.promotionCode === undefined ? {} : {promotionCode:row.promotionCode}) });
    if (row.staffMode !== "SAME_STAFF" && row.staffMode !== "ANY_AVAILABLE") invalidCatalog(400);
    const staffId = row.staffMode === "SAME_STAFF" ? catalogId(row.staffId, 400) : void 0;
    if (row.staffMode === "ANY_AVAILABLE" && (row.staffId !== void 0 || recipe.selections.some((item) => item.staffId !== void 0)) || row.staffMode === "SAME_STAFF" && recipe.selections.some((item) => item.staffId !== void 0 && item.staffId !== staffId)) invalidCatalog(400);
    const { starts: _starts, ...dates } = calendar;
    return Object.freeze({
      ...recipe,
      ...dates,
      staffMode: row.staffMode,
      ...staffId === void 0 ? {} : { staffId },
      selections: staffId === void 0 ? recipe.selections : Object.freeze(recipe.selections.map((item) => Object.freeze({ ...item, staffId })))
    });
  } catch {
    return invalidCatalog(400);
  }
}
function policy(value, business) {
  const row = record(value), businessId = catalogId(row.businessId);
  if (businessId !== business) throw new ApiError("C\u01A1 s\u1EDF \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng t\u1EA3i l\u1EA1i th\xF4ng tin \u0111\u1EB7t l\u1ECBch \u0111\u1ECBnh k\u1EF3.", 409);
  const lateCancellations = integer(row.lateCancellations, 0, Number.MAX_SAFE_INTEGER), noShows = integer(row.noShows, 0, Number.MAX_SAFE_INTEGER), score = integer(row.score, 0, Number.MAX_SAFE_INTEGER);
  const warningLevel = score >= 3 ? "WARNING_LEVEL_2" : score === 2 ? "WARNING_LEVEL_1" : "NORMAL";
  let restriction = null;
  if (row.restriction !== null) {
    const stored = record(row.restriction), startsAt = instant(stored.startsAt), endsAt = instant(stored.endsAt);
    if (typeof stored.active !== "boolean" || Date.parse(startsAt) >= Date.parse(endsAt)) invalidCatalog();
    restriction = Object.freeze({ active: stored.active, startsAt, endsAt });
  }
  const active = restriction?.active ?? false;
  if (row.windowDays !== 90 || row.warningLevel !== warningLevel || row.selfBookingAllowed !== !active || row.acknowledgmentRequired !== (score === 3 && !active)) invalidCatalog();
  return Object.freeze({
    businessId,
    windowDays: 90,
    lateCancellations,
    noShows,
    score,
    warningLevel,
    selfBookingAllowed: row.selfBookingAllowed,
    acknowledgmentRequired: row.acknowledgmentRequired,
    restriction
  });
}
function recurringPreview(value, input, businessId) {
  const row = record(value), branchId = catalogId(row.branchId), serverNow = instant(row.serverNow);
  if (branchId !== input.branchId) throw new ApiError("Chi nh\xE1nh \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng ch\u1ECDn l\u1EA1i l\u1ECBch \u0111\u1ECBnh k\u1EF3.", 409);
  const calendar = recurringCalendar({
    frequency: input.frequency,
    startDate: input.startDate,
    preferredTime: input.preferredTime,
    occurrenceCount: input.occurrenceCount,
    ...input.endDate === void 0 ? {} : { endDate: input.endDate }
  });
  if (row.timezone !== "Asia/Ho_Chi_Minh" || row.frequency !== input.frequency || row.staffMode !== input.staffMode || row.occurrenceCount !== input.occurrenceCount || row.policy !== "ALL_OR_NOTHING" || row.reservation !== false || !Array.isArray(row.occurrences) || row.occurrences.length !== calendar.starts.length) invalidCatalog();
  const customerPolicy = policy(row.customerPolicy, businessId);
  if (!Array.isArray(row.blockingReasons) || row.blockingReasons.some((reason) => !blockers.includes(reason)) || new Set(row.blockingReasons).size !== row.blockingReasons.length) invalidCatalog();
  const blockingReasons = Object.freeze([...row.blockingReasons]);
  if (blockingReasons.includes("CUSTOMER_RESTRICTED") !== !customerPolicy.selfBookingAllowed || blockingReasons.includes("WARNING_ACKNOWLEDGMENT_REQUIRED") !== customerPolicy.acknowledgmentRequired) invalidCatalog();
  let sharedQuote;
  const occurrences = Object.freeze(row.occurrences.map((value2, ordinal) => {
    const item = record(value2), startAt = instant(item.startAt), endAt = instant(item.endAt);
    if (item.ordinal !== ordinal || startAt !== calendar.starts[ordinal] || typeof item.available !== "boolean" || !Array.isArray(item.items) || item.items.length < 1 || item.items.length > 100 || !Array.isArray(item.assignments) || (item.available ? item.reasonCode !== null : !conflicts.includes(item.reasonCode) || item.assignments.length !== 0)) invalidCatalog();
    const durationMinutes = item.items.reduce((sum, value3) => sum + integer(record(value3).durationSnapshot, 1, 2147483647), 0);
    const quote = publicPricePreview({ ...item, serverNow, durationMinutes }, input);
    const identity = JSON.stringify(quote);
    if (sharedQuote !== void 0 && sharedQuote !== identity) invalidCatalog();
    sharedQuote = identity;
    if (Date.parse(endAt) - Date.parse(startAt) !== durationMinutes * 6e4) invalidCatalog();
    let assignments = Object.freeze([]);
    if (item.available) {
      const first = record(item.assignments[0]), same = item.assignments.every((value3) => record(value3).staffId === first.staffId);
      const date = new Date(Date.parse(startAt) + 7 * 36e5).toISOString().slice(0, 10);
      assignments = publicBookingAvailability({
        date,
        timezone: "Asia/Ho_Chi_Minh",
        serverNow,
        durationMinutes,
        slotStepMinutes: 30,
        slots: [{ start: startAt, end: endAt, assignments: item.assignments, staffId: same ? first.staffId : null, staffName: same ? first.staffName : null }]
      }, { branchId, selections: input.selections, date }, quote).slots[0].assignments;
    }
    return Object.freeze({ ordinal, startAt, endAt, available: item.available, reasonCode: item.reasonCode, quote, assignments });
  }));
  if (row.canCreate !== (blockingReasons.length === 0 && occurrences.every((item) => item.available))) invalidCatalog();
  let bookingLimits;
  if(row.bookingLimits !== undefined){
    const limits=record(row.bookingLimits);
    if(!['MANUAL','AUTO'].includes(limits.confirmationMode))invalidCatalog();
    bookingLimits=Object.freeze({bookingHorizonDays:integer(limits.bookingHorizonDays,1,2147483647),leadTimeMinutes:integer(limits.leadTimeMinutes,0,2147483647),maxFutureBookings:integer(limits.maxFutureBookings,1,2147483647),maxPendingBookings:integer(limits.maxPendingBookings,1,2147483647),futureBookingCount:integer(limits.futureBookingCount,0,Number.MAX_SAFE_INTEGER),pendingBookingCount:integer(limits.pendingBookingCount,0,Number.MAX_SAFE_INTEGER),confirmationMode:limits.confirmationMode});
  }
  return Object.freeze({
    branchId,
    timezone: "Asia/Ho_Chi_Minh",
    frequency: input.frequency,
    staffMode: input.staffMode,
    occurrenceCount: input.occurrenceCount,
    serverNow,
    ...(bookingLimits ? {bookingLimits} : {}),
    customerPolicy,
    blockingReasons,
    canCreate: row.canCreate,
    occurrences,
    policy: "ALL_OR_NOTHING",
    reservation: false
  });
}
export {
  recurringPreview,
  recurringPreviewInput
};
