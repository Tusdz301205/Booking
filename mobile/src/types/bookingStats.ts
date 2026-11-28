import type { BookingStatus } from './bookings';

export type BookingStatsQuery = Readonly<{ from?: string; to?: string; branchId?: string; status?: BookingStatus }>;
export type BookingStats = Readonly<{
  totalBookings: number; byStatus: Readonly<Record<BookingStatus, number>>;
  filters: Readonly<{ from: string | null; to: string | null; branchId: string | null; status: BookingStatus | null }>;
  metric: 'Booking count; startAt in [from,to); includes cancelled/terminal history and deleted salon references';
}>;
