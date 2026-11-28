import { randomUUID } from 'expo-crypto';
import type { RecurringCreateAttempt, RecurringCreateInput, RecurringCreateOutcome, RecurringCreateReceipt } from '../types/recurringCreate';
import { recurringCreateInput, recurringCreateReceipt } from '../utils/recurringCreateContract';
import { customerCan } from '../utils/customerSession';
import { ApiError, SessionChangedError } from '../utils/requestError';
import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';

export class RecurringCreateError extends ApiError {
  constructor(readonly outcome: RecurringCreateOutcome, reason: unknown) {
    const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được kết quả đặt lịch định kỳ. Vui lòng thử lại cùng yêu cầu.', 0);
    super(error.message, error.status, error.payload, error.retryAfterMs); this.name = 'RecurringCreateError';
  }
}
const attempts = new WeakMap<RecurringCreateAttempt, { body: string; ownerUserId: string; uncertain: boolean }>();
const customer = () => {
  const session = getApiSession();
  if (!session || !customerCan(session, 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
  return session;
};
export const recurringCreateApi = Object.freeze({
  prepare: (value: RecurringCreateInput): RecurringCreateAttempt => {
    try {
      const ownerUserId = customer().user.id, input = recurringCreateInput(value);
      let uuid: string;
      try { uuid = randomUUID(); } catch { throw new ApiError('Chưa tạo được mã yêu cầu an toàn. Vui lòng thử lại.', 0); }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid)) throw new ApiError('Chưa tạo được mã yêu cầu an toàn.', 0);
      const attempt = Object.freeze({ key: 'mobile-recurring-' + uuid.toLowerCase(), ownerUserId, input });
      attempts.set(attempt, { body: JSON.stringify(input), ownerUserId, uncertain: false }); return attempt;
    } catch (reason) { throw new RecurringCreateError('NOT_SENT', reason); }
  },
  submit: async (attempt: RecurringCreateAttempt, options: Readonly<{ signal?: AbortSignal }> = {}): Promise<RecurringCreateReceipt> => {
    const captured = attempts.get(attempt); let dispatched = false, definiteRejection = false;
    try {
      if (!captured) throw new ApiError('Yêu cầu đặt lịch định kỳ không hợp lệ. Vui lòng kiểm tra lại.', 400);
      const lease = captureApiSession(), signal = options.signal;
      const current = () => {
        assertApiSessionCurrent(lease);
        if (customer().user.id !== captured.ownerUserId) throw new SessionChangedError();
        if (signal?.aborted) throw new ApiError('Yêu cầu đã dừng. Hãy kiểm tra kết quả đặt lịch định kỳ trước khi đặt lại.', 0);
      };
      current(); dispatched = true;
      let response: unknown;
      try { response = await apiRequest<unknown>('/recurring', { method: 'POST', headers: { 'Idempotency-Key': attempt.key }, body: captured.body, signal }, 'customer.booking'); }
      catch (reason) {
        current(); definiteRejection = reason instanceof ApiError && reason.name !== 'SessionChangedError' && reason.status >= 400 && reason.status < 500; throw reason;
      }
      current(); const receipt = recurringCreateReceipt(response, attempt.input.occurrenceCount); captured.uncertain = false; return receipt;
    } catch (reason) {
      if (captured && dispatched && !definiteRejection) captured.uncertain = true;
      // A failed retry never proves that an earlier uncertain plan rolled back.
      const outcome = captured?.uncertain ? 'UNKNOWN' : !dispatched ? 'NOT_SENT' : definiteRejection ? 'REJECTED' : 'UNKNOWN';
      throw new RecurringCreateError(outcome, reason);
    }
  },
});
