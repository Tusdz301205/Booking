import type { PricePreviewInput, PublicPricePreview } from './pricePreview';
import type { BookingSlotAssignment } from './bookingAvailability';
import type { SelfBookingPolicy } from './selfBookingPolicy';

export type RecurringFrequency = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
export type RecurringStaffMode = 'SAME_STAFF' | 'ANY_AVAILABLE';
export type RecurringCalendarInput = Readonly<{ frequency: RecurringFrequency; startDate: string; preferredTime: string; occurrenceCount: number; endDate?: string }>;
export type RecurringPreviewInput = PricePreviewInput & RecurringCalendarInput & Readonly<{ staffMode: RecurringStaffMode; staffId?: string }>;
export type RecurringConflict = 'TIME_POLICY' | 'BRANCH_WINDOW' | 'STAFF_UNAVAILABLE' | 'CUSTOMER_OVERLAP';
export type RecurringBlocker = 'CUSTOMER_RESTRICTED' | 'WARNING_ACKNOWLEDGMENT_REQUIRED' | 'FUTURE_BOOKING_LIMIT' | 'PENDING_BOOKING_LIMIT';
export type RecurringOccurrence = Readonly<{
  ordinal: number; startAt: string; endAt: string; available: boolean; reasonCode: RecurringConflict | null;
  quote: PublicPricePreview; assignments: readonly BookingSlotAssignment[];
}>;
export type RecurringCustomerPolicy = Omit<SelfBookingPolicy, 'branchId' | 'businessName'>;
export type RecurringBookingLimits = Readonly<{bookingHorizonDays:number;leadTimeMinutes:number;maxFutureBookings:number;maxPendingBookings:number;confirmationMode:'MANUAL'|'AUTO';futureBookingCount:number;pendingBookingCount:number}>;
export type RecurringPreview = Readonly<{
  branchId: string; timezone: 'Asia/Ho_Chi_Minh'; frequency: RecurringFrequency; staffMode: RecurringStaffMode; occurrenceCount: number;
  bookingLimits?: RecurringBookingLimits;
  serverNow: string; customerPolicy: RecurringCustomerPolicy; blockingReasons: readonly RecurringBlocker[]; canCreate: boolean;
  occurrences: readonly RecurringOccurrence[]; policy: 'ALL_OR_NOTHING'; reservation: false;
}>;
