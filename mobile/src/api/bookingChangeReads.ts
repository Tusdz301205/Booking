import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { BookingChangeReadQuery, OwnBookingChangeQuery } from '../types/bookingChangeReads';
import { bookingChangeReadDetail, bookingChangeReadPage, bookingChangeReadQuery } from '../utils/bookingChangeReadsContract';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Options = Readonly<{ signal?: AbortSignal }>;
async function read<T>(path: string, project: (value: unknown) => T, lease: SessionLease, { signal }: Options): Promise<T> {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
  const current = () => {
    assertApiSessionCurrent(owner);
    if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
    if (signal?.aborted) throw new ApiError('Yêu cầu tải thay đổi lịch đã dừng.', 0);
  };
  current(); let response: unknown;
  try { response = await apiRequest<unknown>(path, { method: 'GET', signal }, 'customer.booking'); }
  catch (error) { current(); throw error; }
  current(); return project(response);
}
// Private GETs only. Persisted outcomes and pendingEffective are read facts,
// never approval commands, availability holds or UNKNOWN-attempt reconciliation.
export const bookingChangeReadsApi = Object.freeze({
  mine: async (input: OwnBookingChangeQuery = {}, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const query = bookingChangeReadQuery(input, true);
    return read(withQuery('/bookings/change-requests/mine', query), value => bookingChangeReadPage(value, query), lease, options);
  },
  history: async (bookingId: string, input: BookingChangeReadQuery = {}, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const id = catalogId(bookingId, 400), query = bookingChangeReadQuery(input);
    return read(withQuery(`/bookings/${id}/change-requests`, query), value => bookingChangeReadPage(value, query, id), lease, options);
  },
  detail: async (requestId: string, lease: SessionLease = captureApiSession(), options: Options & Readonly<{ expectedBookingId?: string }> = {}) => {
    const id = catalogId(requestId, 400), expectedBookingId = options.expectedBookingId === undefined ? undefined : catalogId(options.expectedBookingId, 400);
    return read(`/bookings/change-requests/${id}`, value => bookingChangeReadDetail(value, id, expectedBookingId), lease, options);
  },
});
