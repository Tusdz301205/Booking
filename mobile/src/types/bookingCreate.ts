import type { PricePreviewInput } from './pricePreview';

export type BookingContactInput = Readonly<{ name: string; phone: string; email?: string | null; address?: string | null }>;
export type BookingCreateInput = PricePreviewInput & Readonly<{ startAt: string; contact: BookingContactInput; note?: string | null; violationAcknowledged?: boolean; bookingQuote?: string; depositQuote?: string }>;
export type CapturedBookingCreateInput = PricePreviewInput & Readonly<{
  startAt: string; contact: Readonly<{ name: string; phone: string; email: string | null; address: string | null }>;
  note: string | null; violationAcknowledged?: boolean; bookingQuote?: string; depositQuote?: string;
}>;
export type BookingCreateAttempt = Readonly<{ key: string; ownerUserId: string; input: CapturedBookingCreateInput }>;
export type BookingCreateReceipt = Readonly<{ id: string; bookingCode: string; resultVersion: number }>;
export type BookingCreateOutcome = 'NOT_SENT' | 'REJECTED' | 'UNKNOWN';
