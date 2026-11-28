import type { BookingChangeRead, BookingChangeReadBooking, BookingChangeReadDetail, BookingChangeReadPage, BookingChangeReadQuery, BookingChangeReadStatus, OwnBookingChangeQuery } from '../types/bookingChangeReads';
import { nextBookingSummary } from './nextBookingContract';
import { purchasedBookingDetail } from './bookingHistoryContract';
import { catalogId, catalogPage, catalogQuery, integer, invalidCatalog, money, record, requiredText, text } from './catalogContract';
import type { CatalogQuery } from './catalogContract';
import { ApiError } from './requestError';

const instant = (value: unknown): string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
const optionalInstant = (value: unknown) => value === null ? null : instant(value);
const optionalId = (value: unknown) => value === null ? null : catalogId(value);
function requestStatus(value: unknown): BookingChangeReadStatus {
  if (value !== 'PENDING' && value !== 'APPROVED' && value !== 'REJECTED' && value !== 'EXPIRED') invalidCatalog(); return value;
}
export function bookingChangeReadQuery(input: OwnBookingChangeQuery | BookingChangeReadQuery = {}, mine = false): CatalogQuery {
  try {
    const row = record(input), allowed = ['page', 'limit', 'status', 'requestType', ...(mine ? ['bookingId', 'branchId'] : [])];
    if (Object.keys(row).some(key => !allowed.includes(key))) invalidCatalog(400);
    const page = catalogQuery({ ...(row.page === undefined ? {} : { page: row.page }), ...(row.limit === undefined ? {} : { limit: row.limit }) }, [], 120, false, false);
    const result: CatalogQuery = { ...page, status: row.status === undefined || row.status === 'ALL' ? 'ALL' : requestStatus(row.status) };
    if (row.requestType !== undefined) { if (row.requestType !== 'RESCHEDULE' && row.requestType !== 'CANCEL') invalidCatalog(400); result.requestType = row.requestType; }
    if (mine) for (const key of ['bookingId', 'branchId']) if (row[key] !== undefined) result[key] = catalogId(row[key], 400);
    return Object.freeze(result);
  } catch { return invalidCatalog(400); }
}
function bookingSummary(value: unknown): BookingChangeReadBooking {
  const row = record(value), summary = nextBookingSummary(row), pendingExpiresAt = optionalInstant(row.pendingExpiresAt), recurringPlanId = optionalId(row.recurringPlanId);
  const occurrenceOrdinal = row.occurrenceOrdinal === null ? null : integer(row.occurrenceOrdinal, 0, 11), totalEstimatedAmount = money(row.totalEstimatedAmount);
  if ((recurringPlanId === null) !== (occurrenceOrdinal === null) || summary.status === 'PENDING' && pendingExpiresAt === null || !/^\d+\.\d{2}$/.test(totalEstimatedAmount)) invalidCatalog();
  return Object.freeze({ ...summary, bookingCode: requiredText(row.bookingCode, 100), pendingExpiresAt, recurringPlanId, occurrenceOrdinal, totalEstimatedAmount,
    changeRequestCount: integer(row.changeRequestCount, 1, Number.MAX_SAFE_INTEGER), historyCount: integer(row.historyCount, 1, Number.MAX_SAFE_INTEGER) });
}
function project<B extends BookingChangeReadBooking>(value: unknown, serverNow: string, readBooking: (value: unknown) => B): BookingChangeRead<B> {
  const row = record(value), id = catalogId(row.id), bookingId = catalogId(row.bookingId), booking = readBooking(row.booking), status = requestStatus(row.status), requestType = row.requestType;
  if (requestType !== 'CANCEL' && requestType !== 'RESCHEDULE' || bookingId !== booking.id || booking.changeRequestCount < 1) invalidCatalog();
  const proposedStartAt = optionalInstant(row.proposedStartAt), proposedEndAt = optionalInstant(row.proposedEndAt), proposedStaffId = optionalId(row.proposedStaffId);
  if (requestType === 'CANCEL' && (proposedStartAt !== null || proposedEndAt !== null || proposedStaffId !== null)
    || requestType === 'RESCHEDULE' && (proposedStartAt === null || proposedEndAt === null || proposedEndAt <= proposedStartAt)) invalidCatalog();
  const proposedStaff = row.proposedStaff === null ? null : (() => { const staff = record(row.proposedStaff); return Object.freeze({ id: catalogId(staff.id), name: requiredText(staff.name, 160) }); })();
  if ((proposedStaffId === null) !== (proposedStaff === null) || proposedStaff && proposedStaff.id !== proposedStaffId) invalidCatalog();
  const createdAt = instant(row.createdAt), updatedAt = instant(row.updatedAt), expiresAt = instant(row.expiresAt), reviewedAt = optionalInstant(row.reviewedAt), reviewNote = text(row.reviewNote, 1000, true);
  if (updatedAt < createdAt || expiresAt <= createdAt || reviewedAt !== null && (reviewedAt < createdAt || reviewedAt > updatedAt)
    || status === 'PENDING' && (reviewedAt !== null || reviewNote !== null) || (status === 'APPROVED' || status === 'REJECTED') && reviewedAt === null
    || status === 'REJECTED' && (reviewNote === null || !reviewNote.trim()) || typeof row.pendingEffective !== 'boolean') invalidCatalog();
  if (row.pendingEffective && (status !== 'PENDING' || expiresAt <= serverNow || booking.startAt <= serverNow || !['PENDING', 'CONFIRMED'].includes(booking.status)
    || booking.status === 'PENDING' && (booking.pendingExpiresAt === null || booking.pendingExpiresAt <= serverNow))) invalidCatalog();
  // false can describe expired or unavailable history. Do not reconstruct the
  // server predicate from branch.available, or persist an elapsed EXPIRED state.
  if(row.lateReschedule!==undefined&&typeof row.lateReschedule!=='boolean')invalidCatalog();
  return Object.freeze({lateReschedule:row.lateReschedule===true,rescheduleDeadlineAt:row.rescheduleDeadlineAt==null?null:instant(row.rescheduleDeadlineAt), id, bookingId, requestType, status, version: integer(row.version, 0, 2147483647), reason: requiredText(row.reason, 1000), proposedStartAt, proposedEndAt, proposedStaffId,
    proposedStaff, expiresAt, reviewedAt, reviewNote, createdAt, updatedAt, pendingEffective: row.pendingEffective, booking });
}
export function bookingChangeReadPage(value: unknown, query: CatalogQuery, expectedBookingId?: string): BookingChangeReadPage {
  const raw = record(value), serverNow = instant(raw.serverNow), page = catalogPage(value, query, row => project(row, serverNow, bookingSummary));
  if (page.items.length !== Math.min(Math.max(page.total - (page.page - 1) * page.limit, 0), page.limit)) invalidCatalog();
  for (let index = 0; index < page.items.length; index++) {
    const item = page.items[index], previous = page.items[index - 1];
    if (query.status !== 'ALL' && item.status !== query.status || query.requestType !== undefined && item.requestType !== query.requestType
      || query.bookingId !== undefined && item.bookingId !== query.bookingId || expectedBookingId !== undefined && item.bookingId !== expectedBookingId
      || query.branchId !== undefined && item.booking.branch.id !== query.branchId || previous && (previous.createdAt < item.createdAt || previous.createdAt === item.createdAt && previous.id < item.id)) invalidCatalog();
  }
  return Object.freeze({ ...page, serverNow });
}
export function bookingChangeReadDetail(value: unknown, requestId: string, expectedBookingId?: string): BookingChangeReadDetail {
  const raw = record(value), serverNow = instant(raw.serverNow), result = project(value, serverNow, purchasedBookingDetail);
  if (result.id !== requestId || expectedBookingId !== undefined && result.bookingId !== expectedBookingId) throw new ApiError('Yêu cầu hoặc lịch hẹn đã thay đổi. Vui lòng tải lại.', 409);
  // This is the current same-snapshot Booking, not its state at proposal time.
  return Object.freeze({ ...result, serverNow });
}
