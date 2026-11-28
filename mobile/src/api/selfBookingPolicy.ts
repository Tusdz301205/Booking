import { apiRequest, assertApiSessionCurrent, captureApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { SelfBookingPolicyScope } from '../types/selfBookingPolicy';
import { selfBookingPolicy, selfBookingPolicyScope } from '../utils/selfBookingPolicyContract';
import { ApiError } from '../utils/requestError';

export const selfBookingPolicyApi = Object.freeze({
  get: async (input: SelfBookingPolicyScope, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const scope = selfBookingPolicyScope(input), signal = options.signal;
    const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
    const current = () => { assertApiSessionCurrent(owner); if (signal?.aborted) throw new ApiError('Yêu cầu tải chính sách đặt lịch đã dừng.', 0); };
    current();
    let response: unknown;
    try { response = await apiRequest<unknown>(withQuery('/bookings/self-booking-policy', { branchId: scope.branchId }), { method: 'GET', signal }, 'customer.booking'); }
    catch (reason) { current(); throw reason; }
    current();
    // This snapshot is not permission to create later; the Booking transaction
    // rechecks the live Customer policy and any explicit acknowledgment.
    return selfBookingPolicy(response, scope);
  },
});
