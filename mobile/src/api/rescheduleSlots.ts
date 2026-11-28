import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { PurchasedBookingDetail } from '../types/bookingHistory';
import { ownRescheduleSlots, rescheduleSlotsProof, rescheduleSlotsQuery } from '../utils/rescheduleSlotsContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

export const rescheduleSlotsApi = Object.freeze({
  list: async (booking: PurchasedBookingDetail, date: string, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const proof = rescheduleSlotsProof(booking), query = rescheduleSlotsQuery({ date, expectedBookingVersion: proof.version }), signal = options.signal;
    const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
    const current = () => {
      assertApiSessionCurrent(owner);
      if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
      if (signal?.aborted) throw new ApiError('Yêu cầu tải giờ dời lịch đã dừng.', 0);
    };
    current(); let response: unknown;
    try { response = await apiRequest<unknown>(withQuery(`/bookings/${proof.id}/reschedule-slots`, query), { method: 'GET', signal }, 'customer.booking'); }
    catch (error) { current(); throw error; }
    current(); return ownRescheduleSlots(response, query, proof);
  },
});
