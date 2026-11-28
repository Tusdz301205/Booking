import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';
import type { SessionLease } from './client';
import type { RecurringPreviewInput } from '../types/recurringPreview';
import { catalogId } from '../utils/catalogContract';
import { recurringPreview, recurringPreviewInput } from '../utils/recurringPreviewContract';
import { ApiError } from '../utils/requestError';
import { customerCan } from '../utils/customerSession';

export const recurringPreviewApi = Object.freeze({
  preview: async (input: RecurringPreviewInput, expectedBusinessId: string, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const request = recurringPreviewInput(input), businessId = catalogId(expectedBusinessId, 400), signal = options.signal;
    const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
    const current = () => {
      assertApiSessionCurrent(owner);
      if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
      if (signal?.aborted) throw new ApiError('Yêu cầu xem lịch định kỳ đã dừng.', 0);
    };
    current(); let response: unknown;
    try { response = await apiRequest<unknown>('/recurring/preview', { method: 'POST', body: JSON.stringify(request), signal }, 'customer.booking'); }
    catch (reason) { current(); throw reason; }
    current();
    // Complete preview only. This neither reserves occurrences nor authorizes
    // a later create; that transaction rechecks every occurrence atomically.
    return recurringPreview(response, request, businessId);
  },
});
