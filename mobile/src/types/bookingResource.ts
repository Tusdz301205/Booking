import type { BookingHistoryQuery, BookingStatusEvent, PurchasedBookingDetail, PurchasedBookingPage } from './bookingHistory';
import type { PageQuery, PublicPage } from './catalog';
import type { RecurringPlan, RecurringPlanPage, RecurringPlanQuery } from './recurringManagement';
import type { PublicResourceSnapshot } from './publicResource';
import type { BookingStats, BookingStatsQuery } from './bookingStats';
import type { BookingCalendar, BookingCalendarQuery } from './bookingCalendar';
import type { BookingChangeReadDetail, BookingChangeReadPage, BookingChangeReadQuery, OwnBookingChangeQuery } from './bookingChangeReads';

export type BookingResourceRequest =
  | Readonly<{ kind: 'bookings'; query?: BookingHistoryQuery }>
  | Readonly<{ kind: 'booking'; id: string }>
  | Readonly<{ kind: 'history'; id: string; query?: PageQuery }>
  | Readonly<{ kind: 'plans'; query?: RecurringPlanQuery }>
  | Readonly<{ kind: 'plan'; id: string }>
  | Readonly<{ kind: 'stats'; query?: BookingStatsQuery }>
  | Readonly<{ kind: 'calendar'; query: BookingCalendarQuery }>
  | Readonly<{ kind: 'requests'; query?: OwnBookingChangeQuery }>
  | Readonly<{ kind: 'requestHistory'; id: string; query?: BookingChangeReadQuery }>
  | Readonly<{ kind: 'request'; id: string; expectedBookingId?: string }>;
export type BookingResourceData = {
  bookings: PurchasedBookingPage; booking: PurchasedBookingDetail; history: PublicPage<BookingStatusEvent>; plans: RecurringPlanPage; plan: RecurringPlan; stats: BookingStats; calendar: BookingCalendar;
  requests: BookingChangeReadPage; requestHistory: BookingChangeReadPage; request: BookingChangeReadDetail;
};
export type BookingResourceResult<T> = PublicResourceSnapshot<T> & Readonly<{
  loading: boolean; reload: () => Promise<void>;
  // Current view receipt only, never a guarantee that server state is unchanged.
  isCurrent: (receipt: T | undefined) => boolean;
}>;
