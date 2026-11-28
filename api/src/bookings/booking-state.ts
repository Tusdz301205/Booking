import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { BookingStatus } from '../generated/prisma/client.js';
export const BOOKING_TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = Object.freeze({
  PENDING: Object.freeze(['CONFIRMED', 'CANCELLED', 'REJECTED', 'EXPIRED'] as BookingStatus[]),
  CONFIRMED: Object.freeze(['CHECKED_IN', 'CANCELLED', 'NO_SHOW'] as BookingStatus[]),
  CHECKED_IN: Object.freeze(['COMPLETED', 'CANCELLED'] as BookingStatus[]),
  COMPLETED: Object.freeze([]), CANCELLED: Object.freeze([]), NO_SHOW: Object.freeze([]), REJECTED: Object.freeze([]), EXPIRED: Object.freeze([]),
});
export type SalonTransition = 'CONFIRMED' | 'REJECTED' | 'CHECKED_IN' | 'COMPLETED';
export function assertSalonTransition(booking: { status: BookingStatus; version: number; startAt: Date; pendingExpiresAt: Date | null }, target: SalonTransition, expectedVersion: number,
  role: 'BUSINESS_OWNER' | 'RECEPTIONIST', now: Date, earlyCheckInMinutes: number, reason?: string) {
  if (target === 'COMPLETED' && role !== 'BUSINESS_OWNER') throw new ForbiddenException('Owner completion required');
  if (booking.version !== expectedVersion) throw new ConflictException({code:'BOOKING_VERSION_CHANGED'});
  if (!BOOKING_TRANSITIONS[booking.status].includes(target)) throw new ConflictException({code:'BOOKING_TRANSITION_INVALID'});
  if (booking.status === 'PENDING' && (!booking.pendingExpiresAt || +booking.pendingExpiresAt <= +now)) throw new ConflictException('Pending booking hold has expired');
  if (target === 'CONFIRMED' && +booking.startAt <= +now) throw new ConflictException('Appointment has already started');
  if (target === 'CHECKED_IN' && +now < +booking.startAt - earlyCheckInMinutes * 60000) throw new ConflictException({code:'BOOKING_CHECKIN_TOO_EARLY'});
  if (target === 'REJECTED' && !reason?.trim()) throw new BadRequestException('Rejection reason is required');
}
