import type { RecurringBlocker, RecurringConflict, RecurringCustomerPolicy, RecurringPreview, RecurringPreviewInput } from '../types/recurringPreview';
import { catalogId, integer, invalidCatalog, record } from './catalogContract';
import { pricePreviewInput, publicPricePreview } from './pricePreviewContract';
import { publicBookingAvailability } from './bookingAvailabilityContract';
import { recurringCalendar } from './recurringCalendar';
import { ApiError } from './requestError';

const conflicts: readonly RecurringConflict[] = ['TIME_POLICY', 'BRANCH_WINDOW', 'STAFF_UNAVAILABLE', 'CUSTOMER_OVERLAP'];
const blockers: readonly RecurringBlocker[] = ['CUSTOMER_RESTRICTED', 'WARNING_ACKNOWLEDGMENT_REQUIRED', 'FUTURE_BOOKING_LIMIT', 'PENDING_BOOKING_LIMIT'];
const instant = (value: unknown): string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
export function recurringPreviewInput(value: unknown): RecurringPreviewInput {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['branchId', 'selections', 'frequency', 'startDate', 'preferredTime', 'occurrenceCount', 'endDate', 'staffMode', 'staffId', 'promotionCode'].includes(key))) invalidCatalog(400);
    const calendar = recurringCalendar({ frequency: row.frequency, startDate: row.startDate, preferredTime: row.preferredTime, occurrenceCount: row.occurrenceCount,
      ...(row.endDate === undefined ? {} : { endDate: row.endDate }) });
    const recipe = pricePreviewInput({ branchId: row.branchId, selections: row.selections, ...(row.promotionCode === undefined ? {} : {promotionCode:row.promotionCode}) });
    if (row.staffMode !== 'SAME_STAFF' && row.staffMode !== 'ANY_AVAILABLE') invalidCatalog(400);
    const staffId = row.staffMode === 'SAME_STAFF' ? catalogId(row.staffId, 400) : undefined;
    if (row.staffMode === 'ANY_AVAILABLE' && (row.staffId !== undefined || recipe.selections.some(item => item.staffId !== undefined))
      || row.staffMode === 'SAME_STAFF' && recipe.selections.some(item => item.staffId !== undefined && item.staffId !== staffId)) invalidCatalog(400);
    const { starts: _starts, ...dates } = calendar;
    return Object.freeze({ ...recipe, ...dates, staffMode: row.staffMode,
      ...(staffId === undefined ? {} : { staffId }), selections: staffId === undefined ? recipe.selections : Object.freeze(recipe.selections.map(item => Object.freeze({ ...item, staffId }))) });
  } catch { return invalidCatalog(400); }
}
function policy(value: unknown, business: string): RecurringCustomerPolicy {
  const row = record(value), businessId = catalogId(row.businessId);
  if (businessId !== business) throw new ApiError('Cơ sở đã thay đổi. Vui lòng tải lại thông tin đặt lịch định kỳ.', 409);
  const lateCancellations = integer(row.lateCancellations, 0, Number.MAX_SAFE_INTEGER), noShows = integer(row.noShows, 0, Number.MAX_SAFE_INTEGER), score = integer(row.score, 0, Number.MAX_SAFE_INTEGER);
  const warningLevel = score >= 3 ? 'WARNING_LEVEL_2' : score === 2 ? 'WARNING_LEVEL_1' : 'NORMAL';
  let restriction: RecurringCustomerPolicy['restriction'] = null;
  if (row.restriction !== null) {
    const stored = record(row.restriction), startsAt = instant(stored.startsAt), endsAt = instant(stored.endsAt);
    if (typeof stored.active !== 'boolean' || Date.parse(startsAt) >= Date.parse(endsAt)) invalidCatalog();
    restriction = Object.freeze({ active: stored.active, startsAt, endsAt });
  }
  const active = restriction?.active ?? false;
  if (row.windowDays !== 90 || row.warningLevel !== warningLevel || row.selfBookingAllowed !== !active || row.acknowledgmentRequired !== (score === 3 && !active)) invalidCatalog();
  return Object.freeze({ businessId, windowDays: 90, lateCancellations, noShows, score, warningLevel,
    selfBookingAllowed: row.selfBookingAllowed, acknowledgmentRequired: row.acknowledgmentRequired, restriction });
}
export function recurringPreview(value: unknown, input: RecurringPreviewInput, businessId: string): RecurringPreview {
  const row = record(value), branchId = catalogId(row.branchId), serverNow = instant(row.serverNow);
  if (branchId !== input.branchId) throw new ApiError('Chi nhánh đã thay đổi. Vui lòng chọn lại lịch định kỳ.', 409);
  const calendar = recurringCalendar({ frequency: input.frequency, startDate: input.startDate, preferredTime: input.preferredTime, occurrenceCount: input.occurrenceCount,
    ...(input.endDate === undefined ? {} : { endDate: input.endDate }) });
  if (row.timezone !== 'Asia/Ho_Chi_Minh' || row.frequency !== input.frequency || row.staffMode !== input.staffMode || row.occurrenceCount !== input.occurrenceCount
    || row.policy !== 'ALL_OR_NOTHING' || row.reservation !== false || !Array.isArray(row.occurrences) || row.occurrences.length !== calendar.starts.length) invalidCatalog();
  const customerPolicy = policy(row.customerPolicy, businessId);
  if (!Array.isArray(row.blockingReasons) || row.blockingReasons.some(reason => !blockers.includes(reason)) || new Set(row.blockingReasons).size !== row.blockingReasons.length) invalidCatalog();
  const blockingReasons = Object.freeze([...row.blockingReasons] as RecurringBlocker[]);
  if (blockingReasons.includes('CUSTOMER_RESTRICTED') !== !customerPolicy.selfBookingAllowed
    || blockingReasons.includes('WARNING_ACKNOWLEDGMENT_REQUIRED') !== customerPolicy.acknowledgmentRequired) invalidCatalog();
  let sharedQuote: string | undefined;
  const occurrences = Object.freeze(row.occurrences.map((value, ordinal) => {
    const item = record(value), startAt = instant(item.startAt), endAt = instant(item.endAt);
    if (item.ordinal !== ordinal || startAt !== calendar.starts[ordinal] || typeof item.available !== 'boolean' || !Array.isArray(item.items) || item.items.length < 1 || item.items.length > 100
      || !Array.isArray(item.assignments) || (item.available ? item.reasonCode !== null : !conflicts.includes(item.reasonCode as RecurringConflict) || item.assignments.length !== 0)) invalidCatalog();
    const durationMinutes = item.items.reduce<number>((sum, value) => sum + integer(record(value).durationSnapshot, 1, 2147483647), 0);
    const quote = publicPricePreview({ ...item, serverNow, durationMinutes }, input);
    // Backend loads one recipe and current price decision for this whole read.
    // Every occurrence must describe that same snapshot, even for fixed Combos.
    const identity = JSON.stringify(quote);
    if (sharedQuote !== undefined && sharedQuote !== identity) invalidCatalog();
    sharedQuote = identity;
    if (Date.parse(endAt) - Date.parse(startAt) !== durationMinutes * 60000) invalidCatalog();
    let assignments: RecurringPreview['occurrences'][number]['assignments'] = Object.freeze([]);
    if (item.available) {
      const first = record(item.assignments[0]), same = item.assignments.every(value => record(value).staffId === first.staffId);
      const date = new Date(Date.parse(startAt) + 7 * 3600000).toISOString().slice(0, 10);
      assignments = publicBookingAvailability({ date, timezone: 'Asia/Ho_Chi_Minh', serverNow, durationMinutes, slotStepMinutes: 30,
        slots: [{ start: startAt, end: endAt, assignments: item.assignments, staffId: same ? first.staffId : null, staffName: same ? first.staffName : null }] }, { branchId, selections: input.selections, date }, quote).slots[0].assignments;
    }
    return Object.freeze({ ordinal, startAt, endAt, available: item.available, reasonCode: item.reasonCode as RecurringConflict | null, quote, assignments });
  }));
  if (row.canCreate !== (blockingReasons.length === 0 && occurrences.every(item => item.available))) invalidCatalog();
  let bookingLimits: RecurringPreview['bookingLimits'];
  if (row.bookingLimits !== undefined) {
    const limits = record(row.bookingLimits);
    if (!['MANUAL','AUTO'].includes(String(limits.confirmationMode))) invalidCatalog();
    bookingLimits = Object.freeze({bookingHorizonDays:integer(limits.bookingHorizonDays,1,2147483647),leadTimeMinutes:integer(limits.leadTimeMinutes,0,2147483647),maxFutureBookings:integer(limits.maxFutureBookings,1,2147483647),maxPendingBookings:integer(limits.maxPendingBookings,1,2147483647),confirmationMode:limits.confirmationMode as 'MANUAL'|'AUTO',futureBookingCount:integer(limits.futureBookingCount,0,2147483647),pendingBookingCount:integer(limits.pendingBookingCount,0,2147483647)});
  }
  return Object.freeze({ ...(bookingLimits ? {bookingLimits} : {}), branchId, timezone: 'Asia/Ho_Chi_Minh', frequency: input.frequency, staffMode: input.staffMode, occurrenceCount: input.occurrenceCount,
    serverNow, customerPolicy, blockingReasons, canCreate: row.canCreate, occurrences, policy: 'ALL_OR_NOTHING', reservation: false });
}
