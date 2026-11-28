import type { BookingStatus } from './bookings';
import type { PageQuery, PublicPage } from './catalog';
import type { RecurringFrequency, RecurringStaffMode } from './recurringPreview';
import type { BookingCancellationOutcome } from './bookingCancellation';

export type RecurringPlanStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED';
export type RecurringPlanQuery = PageQuery & Readonly<{ status?: RecurringPlanStatus }>;
export type RecurringPlanOccurrence = Readonly<{
  ordinal: number; bookingId: string; bookingCode: string; status: BookingStatus; startAt: string; endAt: string; version: number;
}>;
export type RecurringPlan = Readonly<{
  id: string; status: RecurringPlanStatus; frequency: RecurringFrequency; staffMode: RecurringStaffMode; staffId: string | null;
  anchorDate: string; preferredMinute: number; timezone: 'Asia/Ho_Chi_Minh'; occurrenceCount: number; resultVersion: number; createdAt: string; updatedAt: string;
  branch: Readonly<{ id: string; name: string; business: Readonly<{ id: string; name: string }> }>;
  occurrences: readonly RecurringPlanOccurrence[];
}>;
export type RecurringPlanPage = PublicPage<RecurringPlan>;
export type RecurringPlanExpectation = Pick<RecurringPlan, 'id' | 'status' | 'occurrenceCount'>;
export type RecurringPlanCommandReceipt = RecurringPlanExpectation & Readonly<{ generatedBookingsUnchanged: true; uncreatedOccurrences: 0 }>;
export type RecurringManagementOutcome = BookingCancellationOutcome;
