import { notificationsApi } from '../api/notifications';
import { isApiSessionCurrent, getApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { CustomerNotification, NotificationState } from '../types/notifications';
import { customerCan } from '../utils/customerSession';
import { createCatalogFeed } from '../utils/catalogFeed';
import type { CatalogFeedError, CatalogFeedSnapshot } from '../utils/catalogFeed';
import { ApiError } from '../utils/requestError';
import { createPublicResource, createPublicResourceCooldown } from './publicResource';

export type NotificationInboxSnapshot = Omit<CatalogFeedSnapshot<CustomerNotification>, 'phase'> & Readonly<{
  phase: CatalogFeedSnapshot<CustomerNotification>['phase'] | 'SUSPENDED'; state: NotificationState;
  unreadCount: number | null; marking: string | null; markError: CatalogFeedError | null;
}>;
const empty = Object.freeze([]) as readonly CustomerNotification[];
export function createNotificationRequests(lease: SessionLease, state: NotificationState, isCurrent: () => boolean,
  cooldowns = { read: createPublicResourceCooldown(), marker: createPublicResourceCooldown() }) {
  const owner = Object.freeze({ ...lease }), listeners = new Set<() => void>(), reads = new Set<ReturnType<typeof createPublicResource<unknown>>>();
  const suspended: NotificationInboxSnapshot = Object.freeze({ phase: 'SUSPENDED', state, items: empty, total: null, unreadCount: null, page: 0, limit: 20,
    hasMore: false, isLoadingMore: false, error: null, moreError: null, marking: null, markError: null });
  let active = false, revision = 0, unreadCount: number | null = null, snapshot = suspended, markError: CatalogFeedError | null = null;
  let feed: ReturnType<typeof makeFeed> | null = null, unsubscribe: (() => void) | null = null;
  type Marker = { key: string; resource: ReturnType<typeof createPublicResource<unknown>>; promise: Promise<void> };
  let marker: Marker | null = null;
  const current = () => active && isCurrent() && isApiSessionCurrent(owner) && customerCan(getApiSession(), 'notification.self');
  const changed = () => new ApiError('Danh sách thông báo đã thay đổi. Hãy tải lại.', 409);
  const abandoned = () => new ApiError('Lượt xem thông báo đã kết thúc.', 0);
  const notify = () => { for (const listener of listeners) listener(); };
  const publish = () => {
    if (!current() || !feed) return;
    const value = feed.getSnapshot(), failed = Boolean(value.error || value.moreError);
    snapshot = Object.freeze({ ...value, state, items: failed ? empty : value.items,
      unreadCount: value.phase === 'READY' && !failed ? unreadCount : null, marking: marker?.key ?? null, markError }); notify();
  };
  function makeFeed() {
    return createCatalogFeed<CustomerNotification, Readonly<{ limit: 20; state: NotificationState }>>({
      initial: undefined, normalize: () => Object.freeze({ limit: 20, state }),
      validateItems: items => { if (items.some((item, index) => index > 0 && (item.createdAt > items[index - 1].createdAt
        || item.createdAt === items[index - 1].createdAt && item.id >= items[index - 1].id))) throw changed(); },
      load: async (query, lifetime) => {
        for (const previous of reads) previous.stop(); reads.clear();
        const live = () => current() && lifetime.isCurrent();
        if (!live()) throw abandoned();
        const resource = createPublicResource(async options => {
          if (!live() || options.signal.aborted) throw abandoned();
          try { const page = await notificationsApi.list(query, owner, options); if (!live() || options.signal.aborted) throw abandoned(); return page; }
          catch (error) { if (!live() || options.signal.aborted) throw abandoned(); throw error; }
        }, cooldowns.read);
        reads.add(resource);
        try {
          resource.start(); await resource.reload(); if (!live()) throw abandoned(); const result = resource.getSnapshot();
          if (result.phase !== 'READY' || !result.data) { const e = result.error; throw new ApiError(e?.message ?? 'Chưa tải được thông báo.', e?.status ?? 0, undefined, e?.retryAt == null ? undefined : Math.max(0, e.retryAt - Date.now())); }
          if (query.page > 1 && unreadCount !== result.data.unreadCount) throw changed();
          unreadCount = result.data.unreadCount; return result.data;
        } finally { reads.delete(resource); resource.stop(); }
      },
    });
  }
  const receiptCurrent = (receipt: NotificationInboxSnapshot) => current() && snapshot === receipt;
  const ready = (receipt: NotificationInboxSnapshot) => receiptCurrent(receipt) && receipt.phase === 'READY' && !receipt.error && !receipt.moreError && !receipt.isLoadingMore;
  function mark(receipt: NotificationInboxSnapshot, row: CustomerNotification | undefined, onDone?: () => void, onError?: (error: ApiError) => void): Promise<void> {
    if (!ready(receipt) || marker || row && !receipt.items.includes(row) || !row && !(receipt.unreadCount! > 0)) return Promise.resolve();
    if (row?.isRead) { onDone?.(); return Promise.resolve(); }
    const version = revision, key = row?.id ?? 'all';
    const live = () => current() && revision === version && marker === ticket;
    const resource = createPublicResource<unknown>(async options => {
      if (!live() || options.signal.aborted) throw abandoned();
      try { const result = row ? await notificationsApi.markRead(row.id, owner, options) : await notificationsApi.markAllRead(owner, options); if (!live() || options.signal.aborted) throw abandoned(); return result; }
      catch (error) { if (!live() || options.signal.aborted) throw abandoned(); throw error; }
    }, cooldowns.marker);
    const ticket: Marker = { key, resource, promise: Promise.resolve() }; marker = ticket;
    ticket.promise = Promise.resolve().then(async () => {
      try {
        if (!live()) return; resource.start(); await resource.reload(); if (!live()) return;
        const result = resource.getSnapshot(); marker = null;
        markError = result.phase === 'READY' ? null : result.error ?? Object.freeze({ status: 0, message: 'Chưa xác minh được đánh dấu đã đọc. Hãy tải lại thông báo.', retryAt: null });
        // Fetch persisted truth after every settled marker, including a lost
        // acknowledgement. A read never attributes delivery to a lost command.
        const refreshed = feed!.reload(); publish();
        if (current() && revision === version) {
          if (!markError) onDone?.();
          else onError?.(new ApiError(markError.message, markError.status, undefined, markError.retryAt == null ? undefined : Math.max(0, markError.retryAt - Date.now())));
        }
        await refreshed;
      } finally { resource.stop(); if (marker === ticket) { marker = null; publish(); } }
    }); publish(); return ticket.promise;
  }
  return Object.freeze({
    getSnapshot: () => current() ? snapshot : suspended,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate: () => { if (active) return; active = true; ++revision; unreadCount = null; markError = null; const created = makeFeed(); feed = created; unsubscribe = created.subscribe(publish); publish(); if (current() && feed === created) void created.initialize(); },
    deactivate: () => { active = false; ++revision; unsubscribe?.(); unsubscribe = null; feed?.dispose(); feed = null; for (const resource of reads) resource.stop(); reads.clear(); const old = marker; marker = null; old?.resource.stop(); snapshot = suspended; notify(); },
    reload: (receipt: NotificationInboxSnapshot) => {
      if (!receiptCurrent(receipt) || !feed) return Promise.resolve();
      if (marker) return marker.promise;
      markError = null; return feed.reload();
    },
    loadMore: (receipt: NotificationInboxSnapshot) => receiptCurrent(receipt) && !marker && feed ? receipt.moreError ? feed.reload() : feed.loadMore() : Promise.resolve(),
    markRead: (receipt: NotificationInboxSnapshot, row: CustomerNotification, onDone?: () => void, onError?: (error: ApiError) => void) => mark(receipt, row, onDone, onError),
    markAllRead: (receipt: NotificationInboxSnapshot, onError?: (error: ApiError) => void) => mark(receipt, undefined, undefined, onError),
  });
}
