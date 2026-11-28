export type BookingCancellationInput = Readonly<{ expectedVersion: number; reason: string }>;
export type BookingCancellationReceipt = Readonly<{ id: string; status: 'CANCELLED'; version: number }>;
// UNKNOWN means a sent cancellation may already have committed. Re-read the
// owned Booking before reviewing any further action; this is not a retry key.
export type BookingCancellationOutcome = 'NOT_SENT' | 'REJECTED' | 'UNKNOWN';
