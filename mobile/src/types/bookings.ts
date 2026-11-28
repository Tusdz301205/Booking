export const BOOKING_STATUSES = Object.freeze([
  'PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED',
] as const);
export type BookingStatus = typeof BOOKING_STATUSES[number];
export type NextBookingSummary = Readonly<{
  id: string; status: BookingStatus; version: number; startAt: string; endAt: string; serviceUnitCount: number;
  branch: Readonly<{ id: string; name: string; address: string; timezone: 'Asia/Ho_Chi_Minh'; available: boolean;
    business: Readonly<{ id: string; name: string }> }>;
}>;
export type PurchasedBookingName = Readonly<{
  id: string; serviceId: string; variantId: string | null; comboId: string | null; selectionOrder: number; unitOrdinal: number;
  serviceNameSnapshot: string; variantNameSnapshot: string | null; comboNameSnapshot: string | null;
}>;
export type NextBookingDetail = NextBookingSummary & Readonly<{ items: readonly PurchasedBookingName[] }>;
export type NextBookingResult = Readonly<{ booking: NextBookingDetail | null; total: number }>;
