import { BOOKING_STATUSES } from '../types/bookings';
import type { BookingStats, BookingStatsQuery } from '../types/bookingStats';
import { bookingHistoryQuery } from './bookingHistoryContract';
import { integer, invalidCatalog, record } from './catalogContract';

const METRIC = 'Booking count; startAt in [from,to); includes cancelled/terminal history and deleted salon references';
export function bookingStatsQuery(value: BookingStatsQuery = {}): BookingStatsQuery {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['from', 'to', 'branchId', 'status'].includes(key))) invalidCatalog(400);
    const query = bookingHistoryQuery(row);
    return Object.freeze({ ...(query.from === undefined ? {} : { from: query.from as string, to: query.to as string }),
      ...(query.branchId === undefined ? {} : { branchId: query.branchId as string }),
      ...(query.status === undefined ? {} : { status: query.status as BookingStatsQuery['status'] }) });
  } catch { return invalidCatalog(400); }
}
export function bookingStats(value: unknown, query: BookingStatsQuery): BookingStats {
  const row = record(value), counts = record(row.byStatus), filters = record(row.filters), totalBookings = integer(row.totalBookings, 0, Number.MAX_SAFE_INTEGER);
  if (row.metric !== METRIC || Object.keys(counts).length !== BOOKING_STATUSES.length || Object.keys(counts).some(key => !(BOOKING_STATUSES as readonly string[]).includes(key))) invalidCatalog();
  const byStatus = Object.freeze(Object.fromEntries(BOOKING_STATUSES.map(status => [status, integer(counts[status], 0, Number.MAX_SAFE_INTEGER)]))) as BookingStats['byStatus'];
  if (BOOKING_STATUSES.reduce((sum, status) => sum + BigInt(byStatus[status]), 0n) !== BigInt(totalBookings)
    || query.status !== undefined && BOOKING_STATUSES.some(status => status !== query.status && byStatus[status] !== 0)) invalidCatalog();
  const expected = Object.freeze({ from: query.from ?? null, to: query.to ?? null, branchId: query.branchId ?? null, status: query.status ?? null });
  for (const key of ['from', 'to', 'branchId', 'status'] as const) if (filters[key] !== expected[key]) invalidCatalog();
  // Counts cover all matching owned Bookings, independently of a list page.
  // A separate list request is another snapshot; this read promises no atomic
  // correlation or mutation permission between the two responses.
  return Object.freeze({ totalBookings, byStatus, filters: expected, metric: METRIC });
}
