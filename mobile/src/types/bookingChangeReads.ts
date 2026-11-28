import type { BookingChangeSummary, PurchasedBookingDetail, PurchasedBookingSummary } from './bookingHistory';
import type { PageQuery, PublicPage } from './catalog';

export type BookingChangeReadStatus = BookingChangeSummary['status'];
export type BookingChangeReadQuery = PageQuery & Readonly<{ status?: BookingChangeReadStatus | 'ALL'; requestType?: BookingChangeSummary['requestType'] }>;
export type OwnBookingChangeQuery = BookingChangeReadQuery & Readonly<{ bookingId?: string; branchId?: string }>;
// Mine/history contain a Booking summary without purchased display units.
export type BookingChangeReadBooking = Omit<PurchasedBookingSummary, 'items'>;
export type BookingChangeRead<B extends BookingChangeReadBooking = BookingChangeReadBooking> = BookingChangeSummary & Readonly<{
  lateReschedule?:boolean;rescheduleDeadlineAt?:string|null;
  bookingId: string; updatedAt: string; pendingEffective: boolean;
  proposedStaff: Readonly<{ id: string; name: string }> | null; booking: B;
}>;
export type BookingChangeReadPage = PublicPage<BookingChangeRead> & Readonly<{ serverNow: string }>;
// Deliberately private, like the existing owned detail DTO: includes purchased
// units and own contact; no raw violation, actor, session or command metadata.
export type BookingChangeReadDetail = BookingChangeRead<PurchasedBookingDetail> & Readonly<{ serverNow: string }>;
