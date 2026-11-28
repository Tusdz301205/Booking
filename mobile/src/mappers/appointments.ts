import type { BookingStatus } from '../types/bookings';
import type { PurchasedBookingSummary } from '../types/bookingHistory';
import { purchasedBookingSummary } from '../utils/bookingHistoryContract';

export type Appointment = Readonly<{
  id: string; bookingCode: string; branchId: string; comboTitle: string; shopName: string; address: string; staffName: string;
  price: string; date: string; time: string; startAt: string; status: BookingStatus; branchAvailable: boolean;
}>;
// Preserve the original card fields while using purchased display snapshots and
// exact Decimal strings. Current Staff is a resource label, never a login actor.
export function mapPurchasedAppointment(value: PurchasedBookingSummary): Appointment {
  const booking = purchasedBookingSummary(value), start = new Date(Date.parse(booking.startAt) + 7 * 3600000), two = (n: number) => String(n).padStart(2, '0');
  const seen = new Set<string>(), staffNames: string[] = [];
  for (const unit of booking.items) if (!seen.has(unit.staffId)) { seen.add(unit.staffId); staffNames.push(unit.staff.name); }
  return Object.freeze({ id: booking.id, bookingCode: booking.bookingCode, branchId: booking.branch.id,
    comboTitle: booking.items.map(unit => [unit.comboNameSnapshot, unit.serviceNameSnapshot, unit.variantNameSnapshot].filter(value => value !== null).join(' · ')).join(', '),
    shopName: booking.branch.name, address: booking.branch.address, staffName: staffNames.join(', '), price: booking.totalEstimatedAmount,
    date: `${two(start.getUTCDate())}/${two(start.getUTCMonth() + 1)}/${start.getUTCFullYear()}`, time: `${two(start.getUTCHours())}:${two(start.getUTCMinutes())}`,
    startAt: booking.startAt, status: booking.status, branchAvailable: booking.branch.available });
}
export function isPastPending(item: Appointment, now = Date.now()): boolean {
  return (item.status === 'PENDING' || item.status === 'CONFIRMED') && Date.parse(item.startAt) <= now;
}
