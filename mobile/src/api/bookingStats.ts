import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { BookingStatsQuery } from '../types/bookingStats';
import { bookingStats, bookingStatsQuery } from '../utils/bookingStatsContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

export const bookingStatsApi = Object.freeze({
  get: async (input: BookingStatsQuery = {}, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const query = bookingStatsQuery(input), signal = options.signal;
    const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
    const current = () => {
      assertApiSessionCurrent(owner);
      if (!customerCan(getApiSession(), 'customer.profile')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
      if (signal?.aborted) throw new ApiError('Yêu cầu tải thống kê lịch hẹn đã dừng.', 0);
    };
    current(); let response: unknown;
    try { response = await apiRequest<unknown>(withQuery('/users/me/booking-stats', query), { method: 'GET', signal }, 'customer.profile'); }
    catch (reason) { current(); throw reason; }
    current(); return bookingStats(response, query);
  },
});
