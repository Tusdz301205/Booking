import { NOTIFICATION_TYPES } from '../types/notifications';
import type { CustomerNotification, CustomerNotificationPage, CustomerNotificationTarget, NotificationQuery, NotificationState, NotificationType } from '../types/notifications';
import { catalogId, catalogPage, catalogQuery, integer, invalidCatalog, record, requiredText } from './catalogContract';
import type { CatalogQuery } from './catalogContract';

function instant(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
}
export function notificationQuery(input: NotificationQuery = {}): CatalogQuery & Readonly<{ state: NotificationState }> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalidCatalog(400);
  const row = record(input);
  if (Object.keys(row).some(key => !['page', 'limit', 'state'].includes(key))) invalidCatalog(400);
  const query = catalogQuery({ page: row.page, limit: row.limit }, [], 120, false, false), state = row.state === undefined ? 'all' : row.state;
  if (state !== 'all' && state !== 'unread' && state !== 'read') invalidCatalog(400);
  return Object.freeze({ ...query, state });
}
export function customerNotification(value: unknown): CustomerNotification {
  const row = record(value), id = catalogId(row.id), type = requiredText(row.type, 120) as NotificationType;
  if (!NOTIFICATION_TYPES.includes(type)) invalidCatalog();
  const createdAt = instant(row.createdAt), readAt = row.readAt === null ? null : instant(row.readAt);
  if (readAt !== null && Date.parse(readAt) < Date.parse(createdAt)) invalidCatalog();
  const bookingId = row.bookingId === null ? null : catalogId(row.bookingId), changeRequestId = row.changeRequestId === null ? null : catalogId(row.changeRequestId);
  let target: CustomerNotificationTarget | null = null;
  if (type === 'WAITLIST_OFFERED') {
    if(bookingId!==null||changeRequestId!==null)invalidCatalog();const raw=record(row.target);if(raw.kind!=='WAITLIST')invalidCatalog();target=Object.freeze({kind:'WAITLIST',id:catalogId(raw.id)});
  } else if (type === 'CHAT_MESSAGE') {
    if (bookingId !== null || changeRequestId !== null) invalidCatalog();
    const raw = record(row.target); if (raw.kind !== 'CHAT') invalidCatalog();
    target = Object.freeze({ kind: 'CHAT', id: catalogId(raw.id) });
  } else if (type.startsWith('BOOKING_CHANGE_')) {
    const raw = record(row.target);
    if (!bookingId || !changeRequestId || raw.kind !== 'CHANGE_REQUEST' || catalogId(raw.id) !== changeRequestId || catalogId(raw.bookingId) !== bookingId) invalidCatalog();
    target = Object.freeze({ kind: 'CHANGE_REQUEST', id: changeRequestId, bookingId });
  } else if (type.startsWith('BOOKING_')) {
    const raw = record(row.target);
    if (!bookingId || changeRequestId !== null || raw.kind !== 'BOOKING' || catalogId(raw.id) !== bookingId) invalidCatalog();
    target = Object.freeze({ kind: 'BOOKING', id: bookingId });
  } else {
    if (bookingId !== null || changeRequestId !== null) invalidCatalog();
    if (row.target !== null) {
      const raw = record(row.target);
      const kind = type === 'BUSINESS_REVIEWED' ? 'BUSINESS'
        : type === 'BRANCH_REVIEWED' || type.startsWith('BRANCH_CHANGE_') ? 'BRANCH' : null;
      if (kind === null || raw.kind !== kind) invalidCatalog();
      catalogId(raw.id);
    }
    // Owner review targets are never Customer navigation destinations. Keep the
    // current account's inbox text without exposing an executable URL/target.
  }
  return Object.freeze({ id, type, title: requiredText(row.title, 1000), body: requiredText(row.body, 8000), createdAt, readAt, isRead: readAt !== null, target });
}
export function customerNotificationPage(value: unknown, query: ReturnType<typeof notificationQuery>): CustomerNotificationPage {
  const raw = record(value), page = catalogPage(raw, query, customerNotification), unreadCount = integer(raw.unreadCount, 0, Number.MAX_SAFE_INTEGER);
  if (page.items.length !== Math.min(page.limit, Math.max(0, page.total - (page.page - 1) * page.limit))
    || query.state === 'unread' && (page.total !== unreadCount || page.items.some(item => item.isRead))
    || query.state === 'read' && page.items.some(item => !item.isRead)
    || query.state === 'all' && (unreadCount > page.total || page.items.filter(item => !item.isRead).length > unreadCount || page.items.filter(item => item.isRead).length > page.total - unreadCount)
    || page.items.some((item, index) => index > 0 && (item.createdAt > page.items[index - 1].createdAt || item.createdAt === page.items[index - 1].createdAt && item.id >= page.items[index - 1].id))) invalidCatalog();
  return Object.freeze({ ...page, unreadCount });
}
