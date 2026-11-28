import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import type { SessionLease } from './client';
import type { NotificationQuery } from '../types/notifications';
import { customerNotification, customerNotificationPage, notificationQuery } from '../utils/notificationContract';
import { catalogId, integer, invalidCatalog, record } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Options = Readonly<{ signal?: AbortSignal }>;
async function request(path: string, method: 'GET' | 'PATCH', lease: SessionLease, options: Options): Promise<unknown> {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId }), signal = options.signal;
  const current = () => {
    assertApiSessionCurrent(owner);
    if (!customerCan(getApiSession(), 'notification.self')) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
    if (signal?.aborted) throw new ApiError('Đã dừng yêu cầu thông báo.', 0);
  };
  current(); let raw: unknown;
  try { raw = await apiRequest<unknown>(path, { method, signal }, 'notification.self'); }
  catch (error) { current(); throw error; }
  current(); return raw;
}
export const notificationsApi = Object.freeze({
  list: async (input: NotificationQuery = {}, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const query = notificationQuery(input), raw = await request(withQuery('/notifications', query), 'GET', lease, options);
    return customerNotificationPage(raw, query);
  },
  unreadCount: async (lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const raw = record(await request('/notifications/unread-count', 'GET', lease, options));
    return Object.freeze({ unreadCount: integer(raw.unreadCount, 0, Number.MAX_SAFE_INTEGER) });
  },
  markRead: async (notificationId: string, lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const id = catalogId(notificationId, 400), item = customerNotification(await request(`/notifications/${id}/read`, 'PATCH', lease, options));
    if (item.id !== id || !item.isRead) invalidCatalog();
    return item;
  },
  markAllRead: async (lease: SessionLease = captureApiSession(), options: Options = {}) => {
    const raw = record(await request('/notifications/read-all', 'PATCH', lease, options));
    return Object.freeze({ updated: integer(raw.updated, 0, Number.MAX_SAFE_INTEGER) });
  },
});
