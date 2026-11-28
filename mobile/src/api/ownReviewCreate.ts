import type { PurchasedBookingDetail } from '../types/bookingHistory';
import type { OwnReviewCreateAttempt, OwnReviewCreateInput, OwnReviewCreateOutcome, OwnReviewCreateReceipt } from '../types/ownReviewCreate';
import { ownReviewBooking } from '../utils/ownReviewContract';
import { ownReviewCreateInput, ownReviewCreateReceipt } from '../utils/ownReviewCreateContract';
import { customerCan } from '../utils/customerSession';
import { ApiError, SessionChangedError } from '../utils/requestError';
import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';

export class OwnReviewCreateError extends ApiError {
  constructor(readonly outcome: OwnReviewCreateOutcome, reason: unknown) {
    const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được kết quả đánh giá. Vui lòng kiểm tra lại.', 0);
    super(error.message, error.status, error.payload, error.retryAfterMs); this.name = 'OwnReviewCreateError';
  }
}
const attempts = new WeakMap<OwnReviewCreateAttempt, { body: string; booking: PurchasedBookingDetail; ownerUserId: string; uncertain: boolean; inFlight: boolean }>();
const customer = () => {
  const session = getApiSession();
  if (!session || !customerCan(session, 'customer.review')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
  return session;
};
export const ownReviewCreateApi = Object.freeze({
  prepare: (value: PurchasedBookingDetail, input: OwnReviewCreateInput): OwnReviewCreateAttempt => {
    try {
      const ownerUserId = customer().user.id, booking = ownReviewBooking(value), body = ownReviewCreateInput(input, booking);
      const attempt = Object.freeze({ ownerUserId, bookingId: booking.id, input: body });
      attempts.set(attempt, { body: JSON.stringify(body), booking, ownerUserId, uncertain: false, inFlight: false }); return attempt;
    } catch (reason) { throw new OwnReviewCreateError('NOT_SENT', reason); }
  },
  submit: async (attempt: OwnReviewCreateAttempt, options: Readonly<{ signal?: AbortSignal }> = {}): Promise<OwnReviewCreateReceipt> => {
    const captured = attempts.get(attempt); let dispatched = false, rejected = false, acquired = false;
    try {
      if (!captured) throw new ApiError('Đánh giá chưa hợp lệ. Vui lòng kiểm tra lại.', 400);
      const lease = captureApiSession(), signal = options.signal;
      const current = () => {
        assertApiSessionCurrent(lease);
        if (customer().user.id !== captured.ownerUserId) throw new SessionChangedError();
        if (signal?.aborted) throw new ApiError('Đã dừng gửi đánh giá. Vui lòng kiểm tra kết quả trước khi gửi lại.', 0);
      };
      current();
      if (captured.inFlight) throw new ApiError('Đánh giá đang được gửi. Vui lòng đợi kết quả.', 409);
      captured.inFlight = true; acquired = true; dispatched = true; let response: unknown;
      try { response = await apiRequest<unknown>('/reviews', { method: 'POST', body: captured.body, signal }, 'customer.review'); }
      catch (reason) { current(); rejected = reason instanceof ApiError && reason.name !== 'SessionChangedError' && reason.status >= 400 && reason.status < 500; throw reason; }
      current(); const receipt = ownReviewCreateReceipt(response, captured.booking, attempt.input); captured.uncertain = false; return receipt;
    } catch (reason) {
      if (captured && dispatched && !rejected) captured.uncertain = true;
      // A later409 may mean the first POST committed. Only a correlated POST
      // receipt clears this adapter's uncertainty; an owned GET is reconciled
      // separately by the controller and must not assert which POST succeeded.
      throw new OwnReviewCreateError(captured?.uncertain ? 'UNKNOWN' : !dispatched ? 'NOT_SENT' : rejected ? 'REJECTED' : 'UNKNOWN', reason);
    } finally { if (captured && acquired) captured.inFlight = false; }
  },
});
