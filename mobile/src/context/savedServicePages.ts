import { savedServicesApi } from '../api/savedServices';
import { catalogApi } from '../api/catalog';
import { getApiSession, isApiSessionCurrent } from '../api/client';
import type { SessionLease } from '../api/client';
import type { SavedService } from '../types/savedServices';
import type { PublicBranch } from '../types/catalog';
import { customerCan } from '../utils/customerSession';
import { createCatalogFeed } from '../utils/catalogFeed';
import type { CatalogFeedSnapshot } from '../utils/catalogFeed';
import { ApiError } from '../utils/requestError';
import { createPublicResource, createPublicResourceCooldown } from './publicResource';

export type SavedServiceRow = SavedService & Readonly<{ id: string; branch: PublicBranch }>;
export type SavedServiceSnapshot = Omit<CatalogFeedSnapshot<SavedServiceRow>, 'phase'> & Readonly<{ phase: CatalogFeedSnapshot<SavedServiceRow>['phase'] | 'SUSPENDED' }>;
export function createSavedServicePages(lease: SessionLease, isCurrent: () => boolean,
  cooldowns = { list: createPublicResourceCooldown(), branches: createPublicResourceCooldown() }) {
  const owner = Object.freeze({ ...lease }), listeners = new Set<() => void>(), resources = new Set<ReturnType<typeof createPublicResource<unknown>>>();
  const suspended: SavedServiceSnapshot = Object.freeze({ phase: 'SUSPENDED', items: Object.freeze([]), total: null, page: 0, limit: 20, hasMore: false, isLoadingMore: false, error: null, moreError: null });
  let active = false, feed: ReturnType<typeof makeFeed> | null = null, off: (() => void) | null = null, snapshot = suspended;
  const current = () => active && isCurrent() && isApiSessionCurrent(owner) && customerCan(getApiSession(), 'customer.saved');
  const abandoned = () => new ApiError('Lượt xem dịch vụ đã lưu đã thay đổi.', 0);
  const stopReads = () => { for (const resource of resources) resource.stop(); resources.clear(); };
  const notify = () => { for (const listener of listeners) listener(); };
  const publish = () => { if (!current() || !feed) return; const value = feed.getSnapshot(); snapshot = Object.freeze({ ...value,
    items: value.error || value.moreError ? suspended.items : value.items }); notify(); };
  async function read<T>(loader: (options: Readonly<{ signal: AbortSignal }>) => Promise<T>, live: () => boolean, cooldown: ReturnType<typeof createPublicResourceCooldown>): Promise<T> {
    const resource = createPublicResource(async options => {
      const check = () => { if (!live() || options.signal.aborted) throw abandoned(); }; check();
      try { const value = await loader(options); check(); return value; } catch (error) { check(); throw error; }
    }, cooldown); resources.add(resource);
    try { resource.start(); await resource.reload(); if (!live()) throw abandoned(); const value = resource.getSnapshot();
      if (value.phase !== 'READY' || !value.data) { const error = value.error; throw new ApiError(error?.message ?? 'Chưa tải được dịch vụ đã lưu.', error?.status ?? 0, undefined,
        error?.retryAt == null ? undefined : Math.max(0, error.retryAt - Date.now())); } return value.data;
    } finally { resources.delete(resource); resource.stop(); }
  }
  function makeFeed() {
    return createCatalogFeed<SavedServiceRow, Readonly<{ limit: 20 }>>({ initial: undefined, normalize: () => Object.freeze({ limit: 20 }),
      validateItems: items => { if (items.some((row, i) => i > 0 && (row.createdAt > items[i - 1].createdAt || row.createdAt === items[i - 1].createdAt && row.id <= items[i - 1].id)))
        throw new ApiError('Danh sách đã lưu đã thay đổi. Hãy tải lại.', 409); },
      load: async (query, lifetime) => {
        stopReads(); const live = () => current() && lifetime.isCurrent(); if (!live()) throw abandoned();
        const page = await read(options => savedServicesApi.list(query, owner, options), live, cooldowns.list);
        const branches = await read(async options => {
          const ids = [...new Set(page.items.map(row => row.service.branchId))], values = new Map<string, PublicBranch>(); let next = 0, failed = false;
          async function worker() { while (!failed && next < ids.length) { if (!live() || options.signal.aborted) throw abandoned(); const id = ids[next++];
            try { const branch = await catalogApi.branch(id, options); if (!live() || options.signal.aborted) throw abandoned(); values.set(id, branch); }
            catch (error) { failed = true; throw error; } } }
          await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker)); return values;
        }, live, cooldowns.branches);
        return Object.freeze({ ...page, items: Object.freeze(page.items.map(row => Object.freeze({ ...row, id: row.serviceId, branch: branches.get(row.service.branchId)! }))) });
      },
    });
  }
  const receiptCurrent = (receipt: SavedServiceSnapshot) => current() && snapshot === receipt;
  return Object.freeze({
    getSnapshot: () => current() ? snapshot : suspended,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate: () => { if (active) return; active = true; const created = makeFeed(); feed = created; off = created.subscribe(publish); publish(); if (current() && feed === created) void created.initialize(); },
    deactivate: () => { active = false; off?.(); off = null; feed?.dispose(); feed = null; stopReads(); snapshot = suspended; notify(); },
    isCurrent: (receipt: SavedServiceSnapshot, row?: SavedServiceRow) => receiptCurrent(receipt) && receipt.phase === 'READY' && !receipt.error && !receipt.moreError && !receipt.isLoadingMore && (!row || receipt.items.includes(row)),
    reload: (receipt: SavedServiceSnapshot) => receiptCurrent(receipt) && feed ? feed.reload() : Promise.resolve(),
    reconcile: async () => {
      if (!current() || !feed) return; const target = feed;
      // A first-page read already in flight may precede this command's commit.
      // Wait for it, then purchase a new snapshot after the acknowledged write.
      if (target.getSnapshot().phase === 'LOADING') await target.reload();
      if (current() && feed === target) await target.reload();
    },
    loadMore: (receipt: SavedServiceSnapshot) => receiptCurrent(receipt) && feed ? receipt.moreError ? feed.reload() : feed.loadMore() : Promise.resolve(),
  });
}
