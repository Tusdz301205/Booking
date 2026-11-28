import type { RecurringCalendarInput } from '../types/recurringPreview';
import { integer, invalidCatalog, record } from './catalogContract';

function day(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z'))
    || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) invalidCatalog(400);
  return value;
}
// Correlates the server's finite calendar, never availability or reservations.
export function recurringCalendar(value: unknown): RecurringCalendarInput & Readonly<{ starts: readonly string[] }> {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => !['frequency', 'startDate', 'preferredTime', 'occurrenceCount', 'endDate'].includes(key))
      || !['WEEKLY', 'BIWEEKLY', 'MONTHLY'].includes(row.frequency as string) || typeof row.preferredTime !== 'string'
      || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.preferredTime)) invalidCatalog(400);
    const startDate = day(row.startDate), endDate = row.endDate === undefined ? undefined : day(row.endDate);
    const frequency = row.frequency as RecurringCalendarInput['frequency'], occurrenceCount = integer(row.occurrenceCount, 1, 12);
    if (endDate !== undefined && endDate < startDate) invalidCatalog(400);
    const base = new Date(startDate + 'T00:00:00Z'), starts: string[] = [];
    for (let ordinal = 0; ordinal < occurrenceCount; ordinal++) {
      const date = new Date(base);
      if (frequency === 'MONTHLY') {
        date.setUTCMonth(base.getUTCMonth() + ordinal, 1);
        const last = new Date(date); last.setUTCMonth(date.getUTCMonth() + 1, 0);
        date.setUTCDate(Math.min(base.getUTCDate(), last.getUTCDate()));
      } else date.setUTCDate(base.getUTCDate() + ordinal * (frequency === 'WEEKLY' ? 7 : 14));
      const localDay = date.toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(localDay) || endDate !== undefined && localDay > endDate) invalidCatalog(400);
      const start = new Date(localDay + 'T' + row.preferredTime + ':00+07:00').toISOString();
      if (!/^\d{4}-/.test(start)) invalidCatalog(400);
      starts.push(start);
    }
    return Object.freeze({ frequency, startDate, preferredTime: row.preferredTime, occurrenceCount,
      ...(endDate === undefined ? {} : { endDate }), starts: Object.freeze(starts) });
  } catch { return invalidCatalog(400); }
}
