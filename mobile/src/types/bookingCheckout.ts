import type { BookingCreateOutcome, BookingCreateReceipt, CapturedBookingCreateInput } from './bookingCreate';

export type BookingCheckoutError = Readonly<{ status: number; message: string; outcome: BookingCreateOutcome }>;
export type BookingCheckoutSnapshot = Readonly<{
  phase: 'IDLE' | 'SUBMITTING' | 'UNKNOWN' | 'REJECTED' | 'CREATED' | 'SUSPENDED'; locked: boolean;
  input: CapturedBookingCreateInput | undefined; receipt: BookingCreateReceipt | undefined;
  error: BookingCheckoutError | null; retryAt: number | null;
}>;
