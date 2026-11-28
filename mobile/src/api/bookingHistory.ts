import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { BookingHistoryQuery } from '../types/bookingHistory';
import type { PageQuery } from '../types/catalog';
import { bookingHistoryQuery, bookingPageQuery, bookingStatusPage, purchasedBookingDetail, purchasedBookingPage } from '../utils/bookingHistoryContract';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Options = Readonly<{ signal?: AbortSignal }>;
async function read<T>(path: string, project: (value: unknown) => T, lease: SessionLease, { signal }: Options): Promise<T> {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
  const current = () => {
    assertApiSessionCurrent(owner);
    if (!customerCan(getApiSession(), 'customer.booking')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
    if (signal?.aborted) throw new ApiError('Yêu cầu tải lịch hẹn đã dừng.', 0);
  };
  current(); let response: unknown;
  try { response = await apiRequest<unknown>(path, { method: 'GET', signal }, 'customer.booking'); }
  catch (reason) { current(); throw reason; }
  current(); return project(response);
}
// Private read projections only. No current catalogue lookup, mutation, automatic
// pagination/retry, inferred completion, or cancellation permission from a read.
export const bookingHistoryApi = Object.freeze({
  list: async (input: BookingHistoryQuery = {}, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const query = bookingHistoryQuery(input);
    return read(withQuery('/bookings/mine', query), value => purchasedBookingPage(value, query), lease, options);
  },
  detail: async (bookingId: string, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const id = catalogId(bookingId, 400);
    return read(`/bookings/${id}`, value => {
      const detail = purchasedBookingDetail(value);
      if (detail.id !== id) throw new ApiError('Lịch hẹn đã thay đổi. Vui lòng tải lại.', 409);
      return detail;
    }, lease, options);
  },
  history: async (bookingId: string, input: PageQuery = {}, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const id = catalogId(bookingId, 400), query = bookingPageQuery(input);
    return read(withQuery(`/bookings/${id}/history`, query), value => bookingStatusPage(value, query), lease, options);
  },
});
