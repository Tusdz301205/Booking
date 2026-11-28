import type { NextBookingDetail } from './bookings';
export type NextBookingError = Readonly<{ message: string; status: number; retryAt: number | null }>;
export type NextBookingSnapshot = Readonly<{
  phase: 'IDLE' | 'LOADING' | 'READY' | 'ERROR';
  booking: NextBookingDetail | null | undefined; total: number | null; error: NextBookingError | null;
}>;
