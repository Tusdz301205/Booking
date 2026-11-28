import type { PublicBookingSlot } from './bookingAvailability';

export type RescheduleSlotsQuery = Readonly<{ date: string; expectedBookingVersion: number }>;
export type RescheduleSlotsProof = Readonly<{
  id: string; version: number; startAt: string; durationMinutes: number;
  units: readonly Readonly<{ selectionOrder: number; unitOrdinal: number; staffId: string; durationMinutes: number }>[];
}>;
export type OwnRescheduleSlots = Readonly<{
  bookingId: string; bookingVersion: number; date: string; timezone: 'Asia/Ho_Chi_Minh'; serverNow: string;
  lateReschedule?:boolean;rescheduleDeadlineAt?:string|null;
  durationMinutes: number; slotStepMinutes: 30; slots: readonly PublicBookingSlot[];
}>;
