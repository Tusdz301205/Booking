import type { BookingContactInput, CapturedBookingCreateInput } from './bookingCreate';
import type { RecurringPreviewInput } from './recurringPreview';

export type RecurringCreateInput = RecurringPreviewInput & Readonly<{ contact: BookingContactInput; note?: string | null; violationAcknowledged?: boolean; bookingQuote?: string; depositQuote?: string }>;
export type CapturedRecurringCreateInput = RecurringPreviewInput & Pick<CapturedBookingCreateInput, 'contact' | 'note' | 'violationAcknowledged' | 'depositQuote' | 'bookingQuote'>;
export type RecurringCreateAttempt = Readonly<{ key: string; ownerUserId: string; input: CapturedRecurringCreateInput }>;
export type RecurringCreateReceipt = Readonly<{ id: string; resultVersion: number; occurrences: readonly Readonly<{ ordinal: number; bookingId: string }>[] }>;
export type RecurringCreateOutcome = 'NOT_SENT' | 'REJECTED' | 'UNKNOWN';
