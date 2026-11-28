import { BadRequestException, ConflictException } from '@nestjs/common';
import { isISO8601 } from 'class-validator';
import { PolicyValues } from '../branches/branch-policy.service.js';
export const BOOKING_TIMEZONE = 'Asia/Ho_Chi_Minh';
const MINUTE = 60000, DAY = 86400000, HCM_OFFSET = 7 * 60 * MINUTE;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
export interface WeeklyOpening { dayOfWeek: number; isOff: boolean; openMinute: number | null; closeMinute: number | null }
export interface HolidayOpening { date: Date; mode: 'CLOSED' | 'OVERRIDE'; openMinute: number | null; closeMinute: number | null }
function finite(value: Date) { if (!Number.isFinite(+value)) throw new BadRequestException('Invalid booking instant'); }
export function parseBookingInstant(value: string): Date {
  if (typeof value !== 'string' || !INSTANT.test(value) || !isISO8601(value, { strict: true, strictSeparator: true })) throw new BadRequestException('Use an explicit-offset ISO booking instant');
  const date = new Date(value); finite(date); return date;
}
export function addBookingMinutes(startAt: Date, minutes: number): Date {
  finite(startAt);
  if (!Number.isSafeInteger(minutes) || minutes < 0) throw new BadRequestException('Invalid booking duration');
  const milliseconds = minutes * MINUTE;
  if (!Number.isSafeInteger(milliseconds) || !Number.isSafeInteger(+startAt + milliseconds)) throw new BadRequestException('Booking interval is too large');
  const result = new Date(+startAt + milliseconds); finite(result); return result;
}
export function localBookingDay(instant: Date): string {
  finite(instant); const local = new Date(+instant + HCM_OFFSET); finite(local); return local.toISOString().slice(0, 10);
}
export function localDayMinute(day: string, minute: number): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isISO8601(day, { strict: true }) || !Number.isInteger(minute) || minute < 0 || minute > 1440) throw new BadRequestException('Invalid local booking time');
  return addBookingMinutes(new Date(day + 'T00:00:00+07:00'), minute);
}
export function branchOpeningWindow(startAt: Date, weekly: WeeklyOpening | null, holiday: HolidayOpening | null, timezone = BOOKING_TIMEZONE) {
  if (timezone !== BOOKING_TIMEZONE) throw new BadRequestException('Unsupported booking timezone');
  const day = localBookingDay(startAt), weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  if (holiday) finite(holiday.date);
  const special = holiday?.date.toISOString().slice(0, 10) === day ? holiday : null;
  if (special?.mode === 'CLOSED') throw new ConflictException('Branch is closed on this date');
  if (!special && (!weekly || weekly.dayOfWeek !== weekday || weekly.isOff)) throw new ConflictException('Branch has no opening window on this weekday');
  const open = special ? special.openMinute : weekly?.openMinute, close = special ? special.closeMinute : weekly?.closeMinute;
  if (open == null || close == null || !Number.isInteger(open) || !Number.isInteger(close) || open < 0 || open >= 1440 || close > 1440 || close <= open) throw new BadRequestException('Invalid branch opening configuration');
  return { day, startAt: localDayMinute(day, open), endAt: localDayMinute(day, close) };
}
export function assertBranchWindow(startAt: Date, endAt: Date, weekly: WeeklyOpening | null, holiday: HolidayOpening | null, timezone = BOOKING_TIMEZONE) {
  finite(startAt); finite(endAt);
  if (+endAt <= +startAt) throw new BadRequestException('Booking must have positive duration');
  const opening = branchOpeningWindow(startAt, weekly, holiday, timezone);
  if (+startAt < +opening.startAt || +endAt > +opening.endAt) throw new ConflictException('Booking is outside branch opening hours');
  return opening;
}
export function assertBookingPolicy(startAt: Date, now: Date, policy: Pick<PolicyValues, 'leadTimeMinutes' | 'bookingHorizonDays'>) {
  finite(startAt); finite(now);
  if (!Number.isSafeInteger(policy.leadTimeMinutes) || policy.leadTimeMinutes < 0 || !Number.isSafeInteger(policy.bookingHorizonDays) || policy.bookingHorizonDays < 1) throw new BadRequestException('Invalid booking policy');
  const earliest = addBookingMinutes(now, policy.leadTimeMinutes), latest = new Date(+now + policy.bookingHorizonDays * DAY); finite(latest);
  // Lead and horizon refer to the start instant. Equality is permitted at these
  // boundaries, while start<=now is always rejected, even with a zero lead.
  if (+startAt <= +now || +startAt < +earliest || +startAt > +latest) throw new ConflictException('Booking start is outside the permitted booking window');
}
export function assertCustomerCutoff(startAt: Date, now: Date, hours: number) {
  finite(startAt); finite(now);
  if (!Number.isSafeInteger(hours) || hours < 0 || !Number.isSafeInteger(hours * 60)) throw new BadRequestException('Invalid cutoff policy');
  if (+startAt <= +now || +addBookingMinutes(now, hours * 60) > +startAt) throw new ConflictException('Customer change cutoff has passed');
}
