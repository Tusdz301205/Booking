import { apiRequest, assertApiSessionCurrent, captureApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { NextBookingResult } from '../types/bookings';
import { nextBookingDetail, nextBookingSummary } from '../utils/nextBookingContract';
import { catalogPage, invalidCatalog, record } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';

// This is the minimal Home read projection, not the full Booking mutation or
// history API. Purchased names come from detail snapshots, never live catalog.
export const bookingsApi = Object.freeze({
  next: async (lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}): Promise<NextBookingResult> => {
    const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
    const current = () => { assertApiSessionCurrent(owner); if (options.signal?.aborted) throw new ApiError('Yêu cầu tải lịch hẹn đã dừng.', 0); };
    current();
    const query = Object.freeze({ page: 1, limit: 1, tab: 'upcoming', futureOnly: 'true' });
    const response = await apiRequest<unknown>(withQuery('/bookings/mine', query), { signal: options.signal }, 'customer.booking');
    current();
    const raw = record(response);
    if (raw.tab !== 'upcoming') invalidCatalog();
    const page = catalogPage(raw, query, nextBookingSummary);
    if (page.items.length !== Math.min(page.total, 1) || page.items.some(item => !['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(item.status))) invalidCatalog();
    const first = page.items[0];
    if (!first) return Object.freeze({ booking: null, total: 0 });
    current();
    const detailResponse = await apiRequest<unknown>(`/bookings/${first.id}`, { signal: options.signal }, 'customer.booking');
    current();
    const detail = nextBookingDetail(detailResponse);
    if (detail.id !== first.id || detail.status !== first.status || detail.version !== first.version || detail.startAt !== first.startAt
      || detail.endAt !== first.endAt || detail.branch.id !== first.branch.id || detail.serviceUnitCount !== first.serviceUnitCount)
      throw new ApiError('Lịch hẹn đã thay đổi. Vui lòng tải lại.', 409);
    return Object.freeze({ booking: detail, total: page.total });
  },
});
