import { randomUUID } from 'expo-crypto';
import type { BookingChangeAttempt, BookingChangeInput, BookingChangeOutcome, BookingChangeReceipt } from '../types/bookingChange';
import { bookingChangeInput, bookingChangeReceipt } from '../utils/bookingChangeContract';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError, SessionChangedError } from '../utils/requestError';
import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';

export class BookingChangeError extends ApiError {
  constructor(readonly outcome: BookingChangeOutcome, reason: unknown) {
    const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được kết quả gửi yêu cầu. Vui lòng thử lại cùng yêu cầu.', 0);
    super(error.message, error.status, error.payload, error.retryAfterMs); this.name = 'BookingChangeError';
  }
}
const attempts = new WeakMap<BookingChangeAttempt, { body: string; bookingId: string; ownerUserId: string; uncertain: boolean }>();
const customer = () => {
  const session = getApiSession();
  if (!session || !customerCan(session, 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
  return session;
};
export const bookingChangeApi = Object.freeze({
  prepare: (bookingId: string, value: BookingChangeInput): BookingChangeAttempt => {
    try {
      const ownerUserId = customer().user.id, id = catalogId(bookingId, 400), input = bookingChangeInput(value);
      let uuid: string;
      try { uuid = randomUUID(); } catch { throw new ApiError('Chưa tạo được mã yêu cầu an toàn. Vui lòng thử lại.', 0); }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid)) throw new ApiError('Chưa tạo được mã yêu cầu an toàn.', 0);
      const attempt = Object.freeze({ key: 'mobile-change-' + uuid.toLowerCase(), ownerUserId, bookingId: id, input });
      attempts.set(attempt, { body: JSON.stringify(input), bookingId: id, ownerUserId, uncertain: false }); return attempt;
    } catch (reason) { throw new BookingChangeError('NOT_SENT', reason); }
  },
  submit: async (attempt: BookingChangeAttempt, options: Readonly<{ signal?: AbortSignal }> = {}): Promise<BookingChangeReceipt> => {
    const captured = attempts.get(attempt); let dispatched = false, rejected = false;
    try {
      if (!captured) throw new ApiError('Yêu cầu thay đổi lịch không hợp lệ. Vui lòng kiểm tra lại.', 400);
      const lease = captureApiSession(), signal = options.signal;
      const current = () => {
        assertApiSessionCurrent(lease);
        if (customer().user.id !== captured.ownerUserId) throw new SessionChangedError();
        if (signal?.aborted) throw new ApiError('Yêu cầu đã dừng. Hãy kiểm tra kết quả trước khi gửi yêu cầu mới.', 0);
      };
      current(); dispatched = true; let response: unknown;
      try { response = await apiRequest<unknown>(`/bookings/${captured.bookingId}/change-requests`, { method: 'POST', headers: { 'Idempotency-Key': attempt.key }, body: captured.body, signal }, 'customer.booking'); }
      catch (reason) { current(); rejected = reason instanceof ApiError && reason.name !== 'SessionChangedError' && reason.status >= 400 && reason.status < 500; throw reason; }
      current(); const receipt = bookingChangeReceipt(response, captured.bookingId); captured.uncertain = false; return receipt;
    } catch (reason) {
      if (captured && dispatched && !rejected) captured.uncertain = true;
      // Only a correlated receipt resolves an earlier ambiguous delivery.
      throw new BookingChangeError(captured?.uncertain ? 'UNKNOWN' : !dispatched ? 'NOT_SENT' : rejected ? 'REJECTED' : 'UNKNOWN', reason);
    }
  },
});
