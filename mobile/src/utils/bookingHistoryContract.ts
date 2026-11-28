import type { BookingChangeSummary, BookingHistoryQuery, BookingStatusEvent, BookingTab, PurchasedBookingDetail, PurchasedBookingPage, PurchasedBookingSummary } from '../types/bookingHistory';
import type { PageQuery, PublicPage } from '../types/catalog';
import { bookingStatus } from '../data/appointments';
import { catalogId, catalogPage, catalogQuery, integer, invalidCatalog, money, moneyCents, record, requiredText, text } from './catalogContract';
import type { CatalogQuery } from './catalogContract';
import { nextBookingDetail, nextBookingSummary } from './nextBookingContract';

function instant(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
}
const optionalInstant = (value: unknown) => value === null ? null : instant(value);
const optionalId = (value: unknown) => value === null ? null : catalogId(value);
function fixed(value: unknown): string {
  const amount = money(value); if (!/^\d+\.\d{2}$/.test(amount)) invalidCatalog(); return amount;
}
function queryInstant(value: unknown): string {
  if (typeof value !== 'string') invalidCatalog(400);
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts || +parts[2] > 23 || +parts[3] > 59 || +parts[4] > 59) invalidCatalog(400);
  const day = new Date(parts[1] + 'T00:00:00.000Z'), parsed = new Date(value);
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== parts[1] || !Number.isFinite(+parsed)) invalidCatalog(400);
  return instant(parsed.toISOString());
}
export function bookingPageQuery(input: PageQuery = {}): CatalogQuery { return catalogQuery(input, [], 120, false, false); }
export function bookingHistoryQuery(input: BookingHistoryQuery = {}): CatalogQuery & Readonly<{ tab: BookingTab }> {
  try {
    const row = record(input);
    if (Object.keys(row).some(key => !['page', 'limit', 'tab', 'status', 'branchId', 'futureOnly', 'from', 'to'].includes(key))) invalidCatalog(400);
    const page = bookingPageQuery({ ...(row.page === undefined ? {} : { page: row.page as number }), ...(row.limit === undefined ? {} : { limit: row.limit as number }) });
    const tab = row.tab === undefined ? 'upcoming' : row.tab;
    if (tab !== 'upcoming' && tab !== 'completed' && tab !== 'cancelled' && tab !== 'all') invalidCatalog(400);
    const result: CatalogQuery & { tab: BookingTab } = { ...page, tab };
    if (row.status !== undefined) result.status = bookingStatus(row.status);
    if (row.branchId !== undefined) result.branchId = catalogId(row.branchId, 400);
    if (row.futureOnly !== undefined) { if (row.futureOnly !== 'true' && row.futureOnly !== 'false') invalidCatalog(400); result.futureOnly = row.futureOnly; }
    if (row.from !== undefined || row.to !== undefined) {
      const from = queryInstant(row.from), to = queryInstant(row.to), duration = Date.parse(to) - Date.parse(from);
      if (duration <= 0 || duration > 366 * 86400000) invalidCatalog(400);
      result.from = from; result.to = to;
    }
    return Object.freeze(result);
  } catch { return invalidCatalog(400); }
}
export function purchasedBookingSummary(value: unknown): PurchasedBookingSummary {
  const row = record(value), summary = nextBookingSummary(row), pendingExpiresAt = optionalInstant(row.pendingExpiresAt), recurringPlanId = optionalId(row.recurringPlanId);
  const occurrenceOrdinal = row.occurrenceOrdinal === null ? null : integer(row.occurrenceOrdinal, 0, 11);
  if ((recurringPlanId === null) !== (occurrenceOrdinal === null) || summary.status === 'PENDING' && pendingExpiresAt === null) invalidCatalog();
  const items = nextBookingDetail(row).items.map((name, index) => {
    const item = record((row.items as unknown[])[index]), staff = record(item.staff), staffId = catalogId(item.staffId);
    if (catalogId(staff.id) !== staffId) invalidCatalog();
    return Object.freeze({ ...name, staffId, staff: Object.freeze({ id: staffId, name: requiredText(staff.name) }) });
  });
  return Object.freeze({ ...summary, bookingCode: requiredText(row.bookingCode, 100), pendingExpiresAt, recurringPlanId, occurrenceOrdinal,
    totalEstimatedAmount: fixed(row.totalEstimatedAmount), changeRequestCount: integer(row.changeRequestCount, 0, Number.MAX_SAFE_INTEGER), historyCount: integer(row.historyCount, 1, Number.MAX_SAFE_INTEGER), items: Object.freeze(items) });
}
function completePage<T extends { id: string }>(value: unknown, query: CatalogQuery, project: (row: unknown) => T): PublicPage<T> {
  const page = catalogPage(value, query, project);
  if (page.items.length !== Math.min(Math.max(page.total - (page.page - 1) * page.limit, 0), page.limit)) invalidCatalog();
  return page;
}
function ordered(rows: readonly { id: string }[], date: (index: number) => string, descending: boolean): void {
  for (let index = 1; index < rows.length; index++) {
    const previous = date(index - 1), current = date(index), before = previous === current ? rows[index - 1].id < rows[index].id : previous < current;
    if (before === descending) invalidCatalog();
  }
}
export function purchasedBookingPage(value: unknown, query: ReturnType<typeof bookingHistoryQuery>): PurchasedBookingPage {
  const raw = record(value); if (raw.tab !== query.tab) invalidCatalog();
  const page = completePage(raw, query, purchasedBookingSummary);
  for (const item of page.items) {
    if (query.tab === 'upcoming' && !['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(item.status)
      || query.tab === 'completed' && item.status !== 'COMPLETED'
      || query.tab === 'cancelled' && !['CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'].includes(item.status)
      || query.status !== undefined && item.status !== query.status || query.branchId !== undefined && item.branch.id !== query.branchId
      || query.from !== undefined && (item.startAt < query.from || item.startAt >= query.to)) invalidCatalog();
  }
  // futureOnly is evaluated by the server clock; elapsed time never changes status.
  ordered(page.items, index => page.items[index].startAt, query.tab !== 'upcoming');
  return Object.freeze({ ...page, tab: query.tab });
}
function changeSummary(value: unknown): BookingChangeSummary {
  const row = record(value), requestType = row.requestType, status = row.status;
  if (requestType !== 'RESCHEDULE' && requestType !== 'CANCEL' || !['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED'].includes(status as string)) invalidCatalog();
  const proposedStartAt = optionalInstant(row.proposedStartAt), proposedEndAt = optionalInstant(row.proposedEndAt), proposedStaffId = optionalId(row.proposedStaffId);
  if (requestType === 'CANCEL' && (proposedStartAt !== null || proposedEndAt !== null || proposedStaffId !== null)
    || requestType === 'RESCHEDULE' && (proposedStartAt === null || proposedEndAt === null || proposedEndAt <= proposedStartAt)) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), requestType, status: status as BookingChangeSummary['status'], version: integer(row.version, 0, 2147483647), reason: requiredText(row.reason),
    proposedStartAt, proposedEndAt, proposedStaffId, expiresAt: instant(row.expiresAt), reviewedAt: optionalInstant(row.reviewedAt), reviewNote: text(row.reviewNote, 5000, true), createdAt: instant(row.createdAt) });
}
export function purchasedBookingDetail(value: unknown): PurchasedBookingDetail {
  const row = record(value), summary = purchasedBookingSummary(row), contact = record(row.contact);
  const totalOriginalAmount = fixed(row.totalOriginalAmount), totalDiscountAmount = fixed(row.totalDiscountAmount);
  const items = summary.items.map((name, index) => {
    const item = record((row.items as unknown[])[index]), staff = record(item.staff), staffId = catalogId(item.staffId), startAt = instant(item.startAt), endAt = instant(item.endAt);
    const durationSnapshot = integer(item.durationSnapshot, 1, 2147483647);
    if (catalogId(staff.id) !== staffId || Date.parse(endAt) - Date.parse(startAt) !== durationSnapshot * 60000 || startAt < summary.startAt || endAt > summary.endAt) invalidCatalog();
    const priceOriginalSnapshot = fixed(item.priceOriginalSnapshot), discountSnapshot = fixed(item.discountSnapshot), priceFinalSnapshot = fixed(item.priceFinalSnapshot);
    if (moneyCents(priceOriginalSnapshot) - moneyCents(discountSnapshot) !== moneyCents(priceFinalSnapshot)) invalidCatalog();
    const promotionId = optionalId(item.promotionId), promotionNameSnapshot = text(item.promotionNameSnapshot, 160, true), promotionTypeSnapshot = item.promotionTypeSnapshot;
    const promotionValueSnapshot = item.promotionValueSnapshot === null ? null : fixed(item.promotionValueSnapshot);
    if (promotionId === null ? promotionNameSnapshot !== null || promotionTypeSnapshot !== null || promotionValueSnapshot !== null
      : promotionNameSnapshot === null || !promotionNameSnapshot.trim() || promotionTypeSnapshot !== 'FIXED' && promotionTypeSnapshot !== 'PERCENT' || promotionValueSnapshot === null) invalidCatalog();
    if (promotionTypeSnapshot === 'PERCENT' && promotionValueSnapshot !== null && moneyCents(promotionValueSnapshot) > 10000n) invalidCatalog();
    // Staff.name is current joined resource metadata. Purchased service/category/
    // Variant/Combo/promotion names and prices are immutable snapshots.
    return Object.freeze({ ...name, categorySnapshotId: catalogId(item.categorySnapshotId), categoryNameSnapshot: requiredText(item.categoryNameSnapshot, 160), durationSnapshot, startAt, endAt,
      staffId, staff: Object.freeze({ id: staffId, name: requiredText(staff.name) }), priceOriginalSnapshot, discountSnapshot, priceFinalSnapshot,
      promotionId, promotionNameSnapshot, promotionTypeSnapshot: promotionTypeSnapshot as 'FIXED' | 'PERCENT' | null, promotionValueSnapshot });
  });
  const sum = (key: 'priceOriginalSnapshot' | 'discountSnapshot' | 'priceFinalSnapshot') => items.reduce((total, item) => total + moneyCents(item[key]), 0n);
  if (sum('priceOriginalSnapshot') !== moneyCents(totalOriginalAmount) || sum('discountSnapshot') !== moneyCents(totalDiscountAmount)
    || sum('priceFinalSnapshot') !== moneyCents(summary.totalEstimatedAmount) || moneyCents(totalOriginalAmount) - moneyCents(totalDiscountAmount) !== moneyCents(summary.totalEstimatedAmount)
    || Math.min(...items.map(item => Date.parse(item.startAt))) !== Date.parse(summary.startAt) || Math.max(...items.map(item => Date.parse(item.endAt))) !== Date.parse(summary.endAt)) invalidCatalog();
  if (!Array.isArray(row.recentChangeRequests) || row.recentChangeRequests.length !== Math.min(summary.changeRequestCount, 5)) invalidCatalog();
  const recentChangeRequests = row.recentChangeRequests.map(changeSummary);
  if (new Set(recentChangeRequests.map(item => item.id)).size !== recentChangeRequests.length) invalidCatalog();
  ordered(recentChangeRequests, index => recentChangeRequests[index].createdAt, true);
  return Object.freeze({ ...summary, ...(row.cancellationHours == null ? {} : { cancellationHours: integer(row.cancellationHours, 0, 2147483647) }), totalOriginalAmount, totalDiscountAmount, note: text(row.note, 1000, true), createdAt: instant(row.createdAt),
    contact: Object.freeze({ id: catalogId(contact.id), name: requiredText(contact.name, 120), phone: requiredText(contact.phone, 20), email: text(contact.email, 254, true), address: text(contact.address, 500, true) }),
    items: Object.freeze(items), recentChangeRequests: Object.freeze(recentChangeRequests) });
}
export function bookingStatusPage(value: unknown, query: CatalogQuery): PublicPage<BookingStatusEvent> {
  const page = completePage(value, query, value => {
    const row = record(value), fromStatus = row.fromStatus === null ? null : bookingStatus(row.fromStatus), toStatus = bookingStatus(row.toStatus);
    if (fromStatus === null && toStatus !== 'PENDING') invalidCatalog();
    return Object.freeze({ id: catalogId(row.id), fromStatus, toStatus, reason: text(row.reason, 5000, true), occurredAt: instant(row.occurredAt) });
  });
  ordered(page.items, index => page.items[index].occurredAt, true);
  return page;
}
