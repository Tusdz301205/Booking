import type { RecurringPlan, RecurringPlanCommandReceipt, RecurringPlanExpectation, RecurringPlanPage, RecurringPlanQuery, RecurringPlanStatus } from '../types/recurringManagement';
import { bookingStatus } from '../data/appointments';
import { catalogId, catalogPage, catalogQuery, integer, invalidCatalog, record, requiredText } from './catalogContract';
import type { CatalogQuery } from './catalogContract';

function instant(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
}
function planStatus(value: unknown): RecurringPlanStatus {
  if (value !== 'ACTIVE' && value !== 'PAUSED' && value !== 'CANCELLED') invalidCatalog(); return value;
}
export function recurringManagementQuery(value: RecurringPlanQuery = {}): CatalogQuery {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['page', 'limit', 'status'].includes(key))) invalidCatalog(400);
    const page = catalogQuery({ ...(row.page === undefined ? {} : { page: row.page }), ...(row.limit === undefined ? {} : { limit: row.limit }) }, [], 120, false, false);
    return Object.freeze({ ...page, ...(row.status === undefined ? {} : { status: planStatus(row.status) }) });
  } catch { return invalidCatalog(400); }
}
export function recurringPlan(value: unknown): RecurringPlan {
  const row = record(value), branch = record(row.branch), business = record(branch.business), status = planStatus(row.status);
  const frequency = row.frequency, staffMode = row.staffMode, staffId = row.staffId === null ? null : catalogId(row.staffId);
  if (frequency !== 'WEEKLY' && frequency !== 'BIWEEKLY' && frequency !== 'MONTHLY'
    || staffMode !== 'SAME_STAFF' && staffMode !== 'ANY_AVAILABLE' || (staffMode === 'SAME_STAFF') !== (staffId !== null) || row.timezone !== 'Asia/Ho_Chi_Minh') invalidCatalog();
  const occurrenceCount = integer(row.occurrenceCount, 1, 12), anchorDate = instant(row.anchorDate);
  if (!anchorDate.endsWith('T00:00:00.000Z') || !Array.isArray(row.occurrences) || row.occurrences.length !== occurrenceCount) invalidCatalog();
  const seen = new Set<string>();
  const occurrences = row.occurrences.map((value: unknown, index: number) => {
    const item = record(value), ordinal = integer(item.ordinal, 0, 11), bookingId = catalogId(item.bookingId), startAt = instant(item.startAt), endAt = instant(item.endAt);
    if (ordinal !== index || seen.has(bookingId) || endAt <= startAt) invalidCatalog(); seen.add(bookingId);
    return Object.freeze({ ordinal, bookingId, bookingCode: requiredText(item.bookingCode, 100), status: bookingStatus(item.status), startAt, endAt, version: integer(item.version, 0, 2147483647) });
  });
  // Anchor and Staff policy describe the original creation. Approved individual
  // reschedules may move actual Booking times/resources without changing ordinal.
  // Plan status never rewrites any generated Booking's aggregate status.
  return Object.freeze({ id: catalogId(row.id), status, frequency, staffMode, staffId, anchorDate, preferredMinute: integer(row.preferredMinute, 0, 1439), timezone: 'Asia/Ho_Chi_Minh',
    occurrenceCount, resultVersion: integer(row.resultVersion, 1, 2147483647), createdAt: instant(row.createdAt), updatedAt: instant(row.updatedAt),
    branch: Object.freeze({ id: catalogId(branch.id), name: requiredText(branch.name), business: Object.freeze({ id: catalogId(business.id), name: requiredText(business.name) }) }), occurrences: Object.freeze(occurrences) });
}
export function recurringPlanPage(value: unknown, query: CatalogQuery): RecurringPlanPage {
  const page = catalogPage(value, query, recurringPlan);
  if (page.items.length !== Math.min(Math.max(page.total - (page.page - 1) * page.limit, 0), page.limit)) invalidCatalog();
  for (let index = 0; index < page.items.length; index++) {
    const item = page.items[index], previous = page.items[index - 1];
    if (query.status !== undefined && item.status !== query.status || previous && (previous.createdAt < item.createdAt || previous.createdAt === item.createdAt && previous.id < item.id)) invalidCatalog();
  }
  return page;
}
export function recurringPlanExpectation(value: RecurringPlanExpectation): RecurringPlanExpectation {
  try {
    const row = record(value);
    // Accept a complete current read object, projecting only command correlation.
    return Object.freeze({ id: catalogId(row.id), status: planStatus(row.status), occurrenceCount: integer(row.occurrenceCount, 1, 12) });
  } catch { return invalidCatalog(400); }
}
export function recurringPlanTarget(value: unknown): 'ACTIVE' | 'PAUSED' {
  if (value !== 'ACTIVE' && value !== 'PAUSED') invalidCatalog(400); return value;
}
export function recurringPlanCommandReceipt(value: unknown, expected: RecurringPlanExpectation, target: RecurringPlanStatus): RecurringPlanCommandReceipt {
  const row = record(value), id = catalogId(row.id), status = planStatus(row.status), occurrenceCount = integer(row.occurrenceCount, 1, 12);
  if (id !== expected.id || status !== target || occurrenceCount !== expected.occurrenceCount || row.generatedBookingsUnchanged !== true || row.uncreatedOccurrences !== 0) invalidCatalog();
  return Object.freeze({ id, status, occurrenceCount, generatedBookingsUnchanged: true, uncreatedOccurrences: 0 });
}
