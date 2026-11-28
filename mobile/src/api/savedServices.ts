import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { PageQuery } from '../types/catalog';
import type { SavedServicePage } from '../types/savedServices';
import { catalogId, catalogPage, catalogQuery, invalidCatalog } from '../utils/catalogContract';
import { savedAcknowledgement, savedService, savedServiceIds, savedStatuses } from '../utils/savedServiceContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

export const savedServicesApi = Object.freeze({
  list: async (input: PageQuery = {}, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}): Promise<SavedServicePage> => {
    const owner = Object.freeze({ ...lease }), signal = options.signal;
    const current = () => { assertApiSessionCurrent(owner); if (!customerCan(getApiSession(), 'customer.saved')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
      if (signal?.aborted) throw new ApiError('Đã dừng tải dịch vụ đã lưu.', 0); };
    current();
    const query = catalogQuery(input, [], 120, false, false);
    let raw: unknown;
    try { raw = await apiRequest<unknown>(withQuery('/saved-services', query), { signal }, 'customer.saved'); }
    catch (error) { current(); throw error; }
    current();
    const page = catalogPage(raw, query, value => { const item = savedService(value); return Object.freeze({ id: item.serviceId, item }); });
    if (page.items.length !== Math.min(page.limit, Math.max(0, page.total - (page.page - 1) * page.limit))
      || page.items.some((row, index) => index > 0 && (row.item.createdAt > page.items[index - 1].item.createdAt
        || row.item.createdAt === page.items[index - 1].item.createdAt && row.id <= page.items[index - 1].id))) invalidCatalog();
    return Object.freeze({ items: Object.freeze(page.items.map(row => row.item)), total: page.total, page: page.page, limit: page.limit });
  },
  status: async (serviceIds: readonly string[], lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}) => {
    assertApiSessionCurrent(lease);
    const ids = savedServiceIds(serviceIds);
    const raw = await apiRequest<unknown>(withQuery('/saved-services/status', { serviceIds: ids.join(',') }), { signal: options.signal }, 'customer.saved');
    assertApiSessionCurrent(lease);
    return savedStatuses(raw, ids);
  },
  save: async (serviceId: string, lease: SessionLease = captureApiSession()) => {
    assertApiSessionCurrent(lease);
    const id = catalogId(serviceId, 400);
    const raw = await apiRequest<unknown>('/saved-services', { method: 'POST', body: JSON.stringify({ serviceId: id }) }, 'customer.saved');
    assertApiSessionCurrent(lease);
    return savedAcknowledgement(raw, id, true);
  },
  remove: async (serviceId: string, lease: SessionLease = captureApiSession()) => {
    assertApiSessionCurrent(lease);
    const id = catalogId(serviceId, 400);
    const raw = await apiRequest<unknown>(`/saved-services/${id}`, { method: 'DELETE' }, 'customer.saved');
    assertApiSessionCurrent(lease);
    return savedAcknowledgement(raw, id, false);
  },
});
