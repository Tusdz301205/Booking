import type { PricePreviewInput } from './pricePreview';
export type BookingAvailabilityInput = PricePreviewInput & Readonly<{ date: string }>;
export type BookingSlotAssignment = Readonly<{
  selectionOrder: number; unitOrdinal: number; staffId: string; staffName: string; start: string; end: string;
}>;
export type PublicBookingSlot = Readonly<{
  start: string; end: string; staffId: string | null; staffName: string | null; assignments: readonly BookingSlotAssignment[];
}>;
export type PublicBookingAvailability = Readonly<{
  date: string; timezone: 'Asia/Ho_Chi_Minh'; serverNow: string; durationMinutes: number; slotStepMinutes: 30;
  slots: readonly PublicBookingSlot[];
}>;
