import { ApiError } from '../utils/requestError';
import type { CatalogFeedSnapshot } from '../utils/catalogFeed';

export interface PublicCatalogFeed<T> {
  getSnapshot(): CatalogFeedSnapshot<T>;
  subscribe(listener: () => void): () => void;
  initialize(): Promise<void>; reload(): Promise<void>; loadMore(): Promise<void>; dispose(): void;
}
// One binding belongs to one immutable filter key. Its effect lifetime can be
// restarted by React StrictMode without reusing a disposed feed.
export function createCatalogBinding<T>(factory: () => PublicCatalogFeed<T>) {
  let feed: PublicCatalogFeed<T> | null = null, active = false, revision = 0, stop: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const failure = (reason: unknown): CatalogFeedSnapshot<T> => Object.freeze({ phase: 'ERROR', items: Object.freeze([]), total: null, page: 0, limit: 20,
    hasMore: false, isLoadingMore: false, moreError: null, error: Object.freeze({ message: reason instanceof ApiError ? reason.message : 'Chưa tải được danh mục. Vui lòng thử lại.',
      status: reason instanceof ApiError ? reason.status : 0, retryAt: null }) });
  let snapshot: CatalogFeedSnapshot<T>;
  try { feed = factory(); snapshot = feed.getSnapshot(); } catch (reason) { snapshot = failure(reason); }
  const notify = () => { for (const listener of listeners) listener(); };
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate: () => {
      if (active) return;
      active = true;
      const lease = ++revision;
      try {
        feed ??= factory();
        const currentFeed = feed;
        stop = currentFeed.subscribe(() => { if (active && revision === lease && feed === currentFeed) { snapshot = currentFeed.getSnapshot(); notify(); } });
        snapshot = currentFeed.getSnapshot(); notify();
        if (active && revision === lease && feed === currentFeed) void currentFeed.initialize();
      } catch (reason) { if (active && revision === lease) { snapshot = failure(reason); notify(); } }
    },
    deactivate: () => { active = false; ++revision; stop?.(); stop = null; feed?.dispose(); feed = null; },
    reload: (): Promise<void> => active && feed ? feed.reload() : Promise.resolve(),
    loadMore: (): Promise<void> => active && feed ? feed.loadMore() : Promise.resolve(),
  });
}
