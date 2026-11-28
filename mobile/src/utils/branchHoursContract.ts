import type { PublicBranchHours, PublicWorkingDay } from '../types/branchHours';
import { integer, invalidCatalog, record } from './catalogContract';

function minute(value: unknown): number {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(value)) invalidCatalog();
  const [hour, minutes] = value.split(':').map(Number);
  return hour * 60 + minutes;
}

export function publicBranchHours(value: unknown): PublicBranchHours {
  const row = record(value);
  if (typeof row.configured !== 'boolean' || !Array.isArray(row.days) || row.days.length > 7
    || row.configured !== (row.days.length === 7)) invalidCatalog();
  let previous = -1;
  const days: PublicWorkingDay[] = row.days.map(value => {
    const day = record(value), dayOfWeek = integer(day.dayOfWeek, 0, 6);
    if (dayOfWeek <= previous || typeof day.isOff !== 'boolean') invalidCatalog();
    previous = dayOfWeek;
    if (day.isOff) {
      if (day.openTime !== null || day.closeTime !== null) invalidCatalog();
    } else {
      const open = minute(day.openTime), close = minute(day.closeTime);
      if (open >= 1440 || close <= open) invalidCatalog();
    }
    return Object.freeze({ dayOfWeek, isOff: day.isOff, openTime: day.openTime as string | null, closeTime: day.closeTime as string | null });
  });
  return Object.freeze({ configured: row.configured, days: Object.freeze(days) });
}
