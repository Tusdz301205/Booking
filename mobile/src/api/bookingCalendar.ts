import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { BookingCalendarQuery } from '../types/bookingCalendar';
import { bookingCalendar, bookingCalendarQuery } from '../utils/bookingCalendarContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

export const bookingCalendarApi = Object.freeze({
  get: async (input: BookingCalendarQuery, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const query = bookingCalendarQuery(input), signal = options.signal;
    const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
    const current = () => {
      assertApiSessionCurrent(owner);
      if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
      if (signal?.aborted) throw new ApiError('Yêu cầu tải lịch theo tháng đã dừng.', 0);
    };
    current(); let response: unknown;
    try { response = await apiRequest<unknown>(withQuery('/bookings/mine/calendar-summary', query), { method: 'GET', signal }, 'customer.booking'); }
    catch (error) { current(); throw error; }
    current(); return bookingCalendar(response, query);
  },
});
