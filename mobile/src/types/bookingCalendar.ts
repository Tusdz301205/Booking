import type { BookingStatus } from './bookings';
export type BookingCalendarQuery = Readonly<{ from: string; to: string; branchId?: string }>;
export type BookingCalendarDay = Readonly<{ date: string; totalBookings: number; byStatus: Readonly<Record<BookingStatus, number>> }>;
export type BookingCalendar = Readonly<{
  from: string; to: string; branchId: string | null; timezone: 'Asia/Ho_Chi_Minh'; totalBookings: number;
  days: readonly BookingCalendarDay[];
  metric: 'Booking count by HCMC start date; includes terminal history and deleted salon references';
}>;
