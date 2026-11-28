import { randomUUID } from 'expo-crypto';
import type { BookingCreateAttempt, BookingCreateInput, BookingCreateOutcome, BookingCreateReceipt } from '../types/bookingCreate';
import { bookingCreateInput, bookingCreateReceipt } from '../utils/bookingCreateContract';
import { customerCan } from '../utils/customerSession';
import { ApiError, SessionChangedError } from '../utils/requestError';
import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';

export class BookingCreateError extends ApiError {
  constructor(readonly outcome: BookingCreateOutcome, reason: unknown) {
    const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được kết quả đặt lịch. Vui lòng thử lại cùng yêu cầu.', 0);
    super(error.message, error.status, error.payload, error.retryAfterMs); this.name = 'BookingCreateError';
  }
}
// Attempt identity is local to this module. No caller-supplied key/body can
// silently replace a sent command. A later controller owns UI/persistence.
const attempts = new WeakMap<BookingCreateAttempt, { body: string; ownerUserId: string; uncertain: boolean }>();
const customer = () => {
  const session = getApiSession();
  if (!session || !customerCan(session, 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
  return session;
};
export const bookingCreateApi = Object.freeze({
  prepare: (value: BookingCreateInput): BookingCreateAttempt => {
    try {
      const ownerUserId = customer().user.id, input = bookingCreateInput(value);
      let uuid: string;
      try { uuid = randomUUID(); } catch { throw new ApiError('Chưa tạo được mã yêu cầu an toàn. Vui lòng thử lại.', 0); }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid)) throw new ApiError('Chưa tạo được mã yêu cầu an toàn.', 0);
      const attempt = Object.freeze({ key: 'mobile-booking-' + uuid.toLowerCase(), ownerUserId, input });
      attempts.set(attempt, { body: JSON.stringify(input), ownerUserId, uncertain: false }); return attempt;
    } catch (reason) { throw new BookingCreateError('NOT_SENT', reason); }
  },
  submit: async (attempt: BookingCreateAttempt, options: Readonly<{ signal?: AbortSignal }> = {}): Promise<BookingCreateReceipt> => {
    const captured = attempts.get(attempt); let dispatched = false, definiteRejection = false;
    try {
      if (!captured) throw new ApiError('Yêu cầu đặt lịch không hợp lệ. Vui lòng kiểm tra lại.', 400);
      const lease = captureApiSession(), signal = options.signal;
      const current = () => {
        assertApiSessionCurrent(lease);
        if (customer().user.id !== captured.ownerUserId) throw new SessionChangedError();
        if (signal?.aborted) throw new ApiError('Yêu cầu đặt lịch đã dừng. Hãy kiểm tra kết quả trước khi đặt lại.', 0);
      };
      current(); dispatched = true;
      let response: unknown;
      try { response = await apiRequest<unknown>('/bookings', { method: 'POST', headers: { 'Idempotency-Key': attempt.key }, body: captured.body, signal }, 'customer.booking'); }
      catch (reason) {
        current();
        definiteRejection = reason instanceof ApiError && reason.name !== 'SessionChangedError' && reason.status >= 400 && reason.status < 500;
        throw reason;
      }
      current(); const receipt = bookingCreateReceipt(response); captured.uncertain = false; return receipt;
    } catch (reason) {
      if (captured && dispatched && !definiteRejection) captured.uncertain = true;
      // Once uncertain, a later failed read/authorization/error does not prove
      // that the previous create failed. Only its valid receipt settles it.
      const outcome = captured?.uncertain ? 'UNKNOWN' : !dispatched ? 'NOT_SENT' : definiteRejection ? 'REJECTED' : 'UNKNOWN';
      throw new BookingCreateError(outcome, reason);
    }
  },
});
