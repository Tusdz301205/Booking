import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';
import type { SessionLease } from './client';
import type { BookingCancellationInput, BookingCancellationOutcome, BookingCancellationReceipt } from '../types/bookingCancellation';
import { bookingCancellationInput, bookingCancellationReceipt } from '../utils/bookingCancellationContract';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

export class BookingCancellationError extends ApiError {
  constructor(readonly outcome: BookingCancellationOutcome, reason: unknown) {
    const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được kết quả hủy lịch. Vui lòng tải lại lịch hẹn.', 0);
    super(error.message, error.status, error.payload, error.retryAfterMs); this.name = 'BookingCancellationError';
  }
}
export const bookingCancellationApi = Object.freeze({
  cancel: async (bookingId: string, input: BookingCancellationInput, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}): Promise<BookingCancellationReceipt> => {
    let dispatched = false, rejected = false;
    try {
      const id = catalogId(bookingId, 400), body = bookingCancellationInput(input), signal = options.signal;
      const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
      const current = () => {
        assertApiSessionCurrent(owner);
        if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
        if (signal?.aborted) throw new ApiError('Yêu cầu hủy lịch đã dừng. Vui lòng kiểm tra lại trạng thái lịch hẹn.', 0);
      };
      current(); dispatched = true; let response: unknown;
      try { response = await apiRequest<unknown>(`/bookings/${id}/cancel`, { method: 'POST', body: JSON.stringify(body), signal }, 'customer.booking'); }
      catch (reason) {
        current();
        rejected = reason instanceof ApiError && reason.name !== 'SessionChangedError' && reason.status >= 400 && reason.status < 500;
        throw reason;
      }
      current(); return bookingCancellationReceipt(response, id, body.expectedVersion);
    } catch (reason) {
      throw new BookingCancellationError(!dispatched ? 'NOT_SENT' : rejected ? 'REJECTED' : 'UNKNOWN', reason);
    }
  },
});
// This endpoint uses optimistic Booking.version, not durable idempotency.
// No adapter retry or version bump: an uncertain result needs a fresh owned
// read and explicit review. The server rechecks cutoff, hold and whole status.
