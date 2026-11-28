import { bookingTone, tones, type Tone } from '../theme';
import { BOOKING_STATUSES, type BookingStatus } from '../types/bookings';
import { ApiError } from '../utils/requestError';

export type StatusMeta = Readonly<{ label: string; tone: Tone; icon: string; color: string; background: string }>;
function meta(status: BookingStatus, label: string): StatusMeta {
  const { tone, icon } = bookingTone[status];
  return Object.freeze({ label, tone, icon, color: tones[tone].fg, background: tones[tone].bg });
}
// Preserve the original labels and visual tokens, using only the current
// aggregate Booking status returned by the server. Time never changes status.
export const STATUS_META: Readonly<Record<BookingStatus, StatusMeta>> = Object.freeze({
  PENDING: meta('PENDING', 'Chờ cơ sở xác nhận'),
  CONFIRMED: meta('CONFIRMED', 'Đã xác nhận'),
  CHECKED_IN: meta('CHECKED_IN', 'Khách đã đến'),
  COMPLETED: meta('COMPLETED', 'Hoàn thành'),
  CANCELLED: meta('CANCELLED', 'Đã hủy'),
  NO_SHOW: meta('NO_SHOW', 'Không đến'),
  REJECTED: meta('REJECTED', 'Cơ sở từ chối'),
  EXPIRED: meta('EXPIRED', 'Hết hạn xác nhận'),
});
export function bookingStatus(value: unknown): BookingStatus {
  if (typeof value !== 'string' || !(BOOKING_STATUSES as readonly string[]).includes(value))
    throw new ApiError('Trạng thái lịch hẹn chưa hợp lệ. Vui lòng tải lại.', 502);
  return value as BookingStatus;
}
export function bookingStatusMeta(value: BookingStatus): StatusMeta { return STATUS_META[bookingStatus(value)]; }
