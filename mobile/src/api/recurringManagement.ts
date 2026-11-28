import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { RecurringManagementOutcome, RecurringPlanExpectation, RecurringPlanQuery } from '../types/recurringManagement';
import type { BookingCancellationInput } from '../types/bookingCancellation';
import { recurringManagementQuery, recurringPlan, recurringPlanCommandReceipt, recurringPlanExpectation, recurringPlanPage, recurringPlanTarget } from '../utils/recurringManagementContract';
import { bookingCancellationInput, bookingCancellationReceipt } from '../utils/bookingCancellationContract';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Options = Readonly<{ signal?: AbortSignal }>;
function guard(lease: SessionLease, { signal }: Options) {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
  return () => {
    assertApiSessionCurrent(owner);
    if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
    if (signal?.aborted) throw new ApiError('Yêu cầu lịch định kỳ đã dừng. Vui lòng kiểm tra lại trạng thái.', 0);
  };
}
async function read<T>(path: string, project: (raw: unknown) => T, lease: SessionLease, options: Options): Promise<T> {
  const current = guard(lease, options); current(); let response: unknown;
  try { response = await apiRequest<unknown>(path, { method: 'GET', signal: options.signal }, 'customer.booking'); }
  catch (reason) { current(); throw reason; }
  current(); return project(response);
}
export class RecurringManagementError extends ApiError {
  constructor(readonly outcome: RecurringManagementOutcome, reason: unknown) {
    const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được thay đổi lịch định kỳ. Vui lòng tải lại.', 0);
    super(error.message, error.status, error.payload, error.retryAfterMs); this.name = 'RecurringManagementError';
  }
}
type Prepared<T> = Readonly<{ path: string; method: 'PATCH' | 'DELETE'; body: object; project: (raw: unknown) => T }>;
async function command<T>(prepare: () => Prepared<T>, lease: SessionLease, options: Options): Promise<T> {
  let sent = false, rejected = false;
  try {
    const request = prepare(), current = guard(lease, options); current(); sent = true; let response: unknown;
    try { response = await apiRequest<unknown>(request.path, { method: request.method, body: JSON.stringify(request.body), signal: options.signal }, 'customer.booking'); }
    catch (reason) { current(); rejected = reason instanceof ApiError && reason.name !== 'SessionChangedError' && reason.status >= 400 && reason.status < 500; throw reason; }
    current(); return request.project(response);
  } catch (reason) { throw new RecurringManagementError(!sent ? 'NOT_SENT' : rejected ? 'REJECTED' : 'UNKNOWN', reason); }
}
export const recurringManagementApi = Object.freeze({
  list: async (input: RecurringPlanQuery = {}, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const query = recurringManagementQuery(input);
    return read(withQuery('/recurring/mine', query), value => recurringPlanPage(value, query), lease, options);
  },
  detail: async (planId: string, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const id = catalogId(planId, 400);
    return read(`/recurring/${id}`, value => {
      const plan = recurringPlan(value); if (plan.id !== id) throw new ApiError('Lịch định kỳ đã thay đổi. Vui lòng tải lại.', 409); return plan;
    }, lease, options);
  },
  changeStatus: (plan: RecurringPlanExpectation, target: 'ACTIVE' | 'PAUSED', lease: SessionLease = captureApiSession(), options: Options = {}) => command(() => {
    const expected = recurringPlanExpectation(plan), status = recurringPlanTarget(target);
    return { path: `/recurring/${expected.id}/status`, method: 'PATCH', body: Object.freeze({ status, expectedStatus: expected.status }), project: raw => recurringPlanCommandReceipt(raw, expected, status) };
  }, lease, options),
  cancel: (plan: RecurringPlanExpectation, lease: SessionLease = captureApiSession(), options: Options = {}) => command(() => {
    const expected = recurringPlanExpectation(plan);
    return { path: `/recurring/${expected.id}`, method: 'DELETE', body: Object.freeze({ expectedStatus: expected.status }), project: raw => recurringPlanCommandReceipt(raw, expected, 'CANCELLED') };
  }, lease, options),
  cancelOccurrence: (planId: string, bookingId: string, input: BookingCancellationInput, lease: SessionLease = captureApiSession(), options: Options = {}) => command(() => {
    const id = catalogId(planId, 400), target = catalogId(bookingId, 400), body = bookingCancellationInput(input);
    return { path: `/recurring/${id}/occurrences/${target}`, method: 'DELETE', body, project: raw => bookingCancellationReceipt(raw, target, body.expectedVersion) };
  }, lease, options),
});
// No adapter retry, creation or inferred Booking cancellation. UNKNOWN needs a
// fresh owned read/review. resultVersion is the creation receipt, not a mutable
// plan revision: commands use the Backend's expectedStatus concurrency guard.
