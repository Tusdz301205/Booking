export type BookingChangeInput = Readonly<{ expectedBookingVersion: number; reason: string }> & (
  | Readonly<{ requestType: 'CANCEL' }>
  | Readonly<{ requestType: 'RESCHEDULE'; allowLateReschedule?:boolean; proposedStartAt: string; proposedStaffId?: string }>
);
export type BookingChangeAttempt = Readonly<{ key: string; ownerUserId: string; bookingId: string; input: BookingChangeInput }>;
// Creation receipt only. It does not approve a request or move/cancel a Booking.
export type BookingChangeReceipt = Readonly<{ id: string; bookingId: string; resultVersion: number }>;
export type BookingChangeOutcome = 'NOT_SENT' | 'REJECTED' | 'UNKNOWN';
