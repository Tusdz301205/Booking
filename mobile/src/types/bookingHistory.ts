import type { BookingStatus, NextBookingSummary, PurchasedBookingName } from './bookings';
import type { PageQuery, PublicPage } from './catalog';

export type BookingTab = 'upcoming' | 'completed' | 'cancelled' | 'all';
export type BookingHistoryQuery = PageQuery & Readonly<{
  tab?: BookingTab; status?: BookingStatus; branchId?: string; futureOnly?: 'true' | 'false'; from?: string; to?: string;
}>;
export type PurchasedBookingDisplayUnit = PurchasedBookingName & Readonly<{ staffId: string; staff: Readonly<{ id: string; name: string }> }>;
export type PurchasedBookingSummary = NextBookingSummary & Readonly<{
  bookingCode: string; pendingExpiresAt: string | null; recurringPlanId: string | null; occurrenceOrdinal: number | null;
  totalEstimatedAmount: string; changeRequestCount: number; historyCount: number; items: readonly PurchasedBookingDisplayUnit[];
}>;
export type PurchasedBookingUnit = PurchasedBookingDisplayUnit & Readonly<{
  categorySnapshotId: string; categoryNameSnapshot: string; durationSnapshot: number; startAt: string; endAt: string;
  staffId: string; staff: Readonly<{ id: string; name: string }>;
  priceOriginalSnapshot: string; discountSnapshot: string; priceFinalSnapshot: string;
  promotionId: string | null; promotionNameSnapshot: string | null;
  promotionTypeSnapshot: 'FIXED' | 'PERCENT' | null; promotionValueSnapshot: string | null;
}>;
export type BookingChangeSummary = Readonly<{
  id: string; requestType: 'RESCHEDULE' | 'CANCEL'; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED'; version: number;
  reason: string; proposedStartAt: string | null; proposedEndAt: string | null; proposedStaffId: string | null;
  expiresAt: string; reviewedAt: string | null; reviewNote: string | null; createdAt: string;
}>;
export type PurchasedBookingDetail = PurchasedBookingSummary & Readonly<{
  cancellationHours?: number;
  totalOriginalAmount: string; totalDiscountAmount: string; note: string | null; createdAt: string;
  contact: Readonly<{ id: string; name: string; phone: string; email: string | null; address: string | null }>;
  items: readonly PurchasedBookingUnit[]; recentChangeRequests: readonly BookingChangeSummary[];
}>;
export type BookingStatusEvent = Readonly<{
  id: string; fromStatus: BookingStatus | null; toStatus: BookingStatus; reason: string | null; occurredAt: string;
}>;
export type PurchasedBookingPage = PublicPage<PurchasedBookingSummary> & Readonly<{ tab: BookingTab }>;
