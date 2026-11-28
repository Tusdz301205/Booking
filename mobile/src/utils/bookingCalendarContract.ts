import { BOOKING_STATUSES } from '../types/bookings';
import type { BookingCalendar, BookingCalendarDay, BookingCalendarQuery } from '../types/bookingCalendar';
import { bookingHistoryQuery } from './bookingHistoryContract';
import { integer, invalidCatalog, record } from './catalogContract';

const DAY = 86400000, OFFSET = 7 * 3600000;
const METRIC = 'Booking count by HCMC start date; includes terminal history and deleted salon references';
const localDay = (instant: string) => new Date(Date.parse(instant) + OFFSET).toISOString().slice(0, 10);
export function bookingCalendarQuery(value: BookingCalendarQuery): BookingCalendarQuery {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['from', 'to', 'branchId'].includes(key)) || row.from === undefined || row.to === undefined) invalidCatalog(400);
    const parsed = bookingHistoryQuery(row), from = parsed.from as string, to = parsed.to as string, start = Date.parse(from), end = Date.parse(to);
    if ((start + OFFSET) % DAY !== 0 || (end + OFFSET) % DAY !== 0 || end - start > 42 * DAY
      || !/^(?!0000)\d{4}-/.test(from) || !/^(?!0000)\d{4}-/.test(to)) invalidCatalog(400);
    return Object.freeze({ from, to, ...(parsed.branchId === undefined ? {} : { branchId: parsed.branchId as string }) });
  } catch { return invalidCatalog(400); }
}
export function bookingCalendar(value: unknown, input: BookingCalendarQuery): BookingCalendar {
  const query = bookingCalendarQuery(input), row = record(value), totalBookings = integer(row.totalBookings, 0, Number.MAX_SAFE_INTEGER);
  if (row.from !== query.from || row.to !== query.to || row.branchId !== (query.branchId ?? null) || row.timezone !== 'Asia/Ho_Chi_Minh' || row.metric !== METRIC
    || !Array.isArray(row.days) || row.days.length > (Date.parse(query.to) - Date.parse(query.from)) / DAY) invalidCatalog();
  const firstDay = localDay(query.from), lastDay = localDay(query.to);
  let previous = '', total = 0n;
  const days = Object.freeze(Array.from(row.days, value => {
    const day = record(value), date = day.date;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) invalidCatalog();
    const instant = new Date(date + 'T00:00:00.000Z');
    if (!Number.isFinite(+instant) || instant.toISOString().slice(0, 10) !== date || date < firstDay || date >= lastDay || date <= previous) invalidCatalog();
    previous = date;
    const counts = record(day.byStatus), dayTotal = integer(day.totalBookings, 1, Number.MAX_SAFE_INTEGER);
    if (Object.keys(counts).length !== BOOKING_STATUSES.length || Object.keys(counts).some(key => !(BOOKING_STATUSES as readonly string[]).includes(key))) invalidCatalog();
    const byStatus = Object.freeze(Object.fromEntries(BOOKING_STATUSES.map(status => [status, integer(counts[status], 0, Number.MAX_SAFE_INTEGER)]))) as BookingCalendarDay['byStatus'];
    if (BOOKING_STATUSES.reduce((sum, status) => sum + BigInt(byStatus[status]), 0n) !== BigInt(dayTotal)) invalidCatalog();
    total += BigInt(dayTotal); return Object.freeze({ date, totalBookings: dayTotal, byStatus });
  }));
  if (total !== BigInt(totalBookings)) invalidCatalog();
  // Complete marks for this interval only. A separate selected-day list is
  // another snapshot and cannot infer approval or mutation authority.
  return Object.freeze({ from: query.from, to: query.to, branchId: query.branchId ?? null, timezone: 'Asia/Ho_Chi_Minh', totalBookings, days, metric: METRIC });
}
