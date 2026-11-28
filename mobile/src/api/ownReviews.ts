import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';
import type { SessionLease } from './client';
import type { PurchasedBookingDetail } from '../types/bookingHistory';
import { ownBookingReview, ownReviewBooking } from '../utils/ownReviewContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

export const ownReviewsApi = Object.freeze({
  booking: async (value: PurchasedBookingDetail, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const booking = ownReviewBooking(value), owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId }), signal = options.signal;
    const current = () => {
      assertApiSessionCurrent(owner);
      if (!customerCan(getApiSession(), 'customer.review')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
      if (signal?.aborted) throw new ApiError('Yêu cầu tải đánh giá đã dừng.', 0);
    };
    current(); let response: unknown;
    try { response = await apiRequest<unknown>(`/reviews/booking/${booking.id}`, { method: 'GET', signal }, 'customer.review'); }
    catch (error) { current(); throw error; }
    current(); return ownBookingReview(response, booking);
  },
});
