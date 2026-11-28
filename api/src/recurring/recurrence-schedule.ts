import { BadRequestException } from '@nestjs/common';
import { isISO8601 } from 'class-validator';
import { localDayMinute } from '../bookings/bookings.validation.js';
export type Frequency = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
export function expandRecurrence(startDate: string, preferredTime: string, frequency: Frequency, count: number, endDate?: string) {
  const validDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isISO8601(value, { strict: true });
  if (!validDay(startDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(preferredTime) || !['WEEKLY', 'BIWEEKLY', 'MONTHLY'].includes(frequency) || !Number.isInteger(count) || count < 1 || count > 12 || (endDate !== undefined && (!validDay(endDate) || endDate < startDate))) throw new BadRequestException('Invalid recurring calendar');
  const base = new Date(startDate + 'T00:00:00Z'), minute = Number(preferredTime.slice(0, 2)) * 60 + Number(preferredTime.slice(3)), starts: Date[] = [];
  for (let ordinal = 0; ordinal < count; ordinal++) {
    const date = new Date(base);
    if (frequency === 'MONTHLY') {
      date.setUTCMonth(base.getUTCMonth() + ordinal, 1);
      const end = new Date(date); end.setUTCMonth(date.getUTCMonth() + 1, 0);
      date.setUTCDate(Math.min(base.getUTCDate(), end.getUTCDate()));
    } else date.setUTCDate(base.getUTCDate() + ordinal * (frequency === 'WEEKLY' ? 7 : 14));
    const day = date.toISOString().slice(0, 10);
    if (endDate && day > endDate) throw new BadRequestException('End date must include every requested occurrence');
    starts.push(localDayMinute(day, minute));
  }
  return { anchorDate: base, preferredMinute: minute, starts };
}
