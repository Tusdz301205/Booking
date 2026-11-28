import type { PublicPage } from '../types/catalog';
import { ApiError } from './requestError';
import { withRequestDeadline } from './requestDeadline';

export type CatalogFeedError = Readonly<{ message: string; status: number; retryAt: number | null }>;
export type CatalogFeedSnapshot<T> = Readonly<{
  phase: 'IDLE' | 'LOADING' | 'READY' | 'ERROR'; items: readonly T[];
  total: number | null; page: number; limit: number; hasMore: boolean; isLoadingMore: boolean;
  error: CatalogFeedError | null; moreError: CatalogFeedError | null;
}>;
type Filters = Readonly<{ limit: number }>;
function feedError(reason: unknown): CatalogFeedError {
  const error = reason instanceof ApiError ? reason : null;
  return Object.freeze({ message: error?.message ?? 'Chưa tải được danh mục. Vui lòng thử lại.', status: error?.status ?? 0,
    retryAt: error?.retryAfterMs === undefined ? null : Date.now() + error.retryAfterMs });
}

// Public data does not belong to an auth session. Its lifetime belongs to the
// exact filters and this consumer instance; it must never publish after disposal.
export function createCatalogFeed<T extends { id: string }, Q extends Filters>(options: {
  initial: unknown; normalize: (input: unknown) => Q;
  load: (query: Q & Readonly<{ page: number }>, lifetime: Readonly<{ isCurrent: () => boolean; signal: AbortSignal }>) => Promise<PublicPage<T>>;
  // Use only when the loader already bounds and cancels its complete operation.
  loadOwnsDeadline?: boolean;
  validateItems?: (items: readonly T[]) => void;
}) {
  let query = options.normalize(options.initial), revision = 0, disposed = false, validQuery = true;
  const listeners = new Set<() => void>();
  const blank = (phase: CatalogFeedSnapshot<T>['phase']): CatalogFeedSnapshot<T> => Object.freeze({ phase, items: Object.freeze([]) as readonly T[],
    total: null, page: 0, limit: query.limit, hasMore: false, isLoadingMore: false, error: null, moreError: null });
  let snapshot = blank('IDLE');
  let initialPending: Promise<void> | null = null, morePending: Promise<void> | null = null;
  let controller: AbortController | null = null;
  const publish = (next: CatalogFeedSnapshot<T>) => { if (!disposed) { snapshot = Object.freeze(next); for (const listener of listeners) listener(); } };
  const current = (lease: number) => !disposed && lease === revision;
  const load = (target: Q & Readonly<{ page: number }>, lease: number, signal: AbortSignal) => {
    const read = (ownedSignal: AbortSignal) => options.load(target, { signal: ownedSignal, isCurrent: () => current(lease) && !ownedSignal.aborted });
    return options.loadOwnsDeadline ? read(signal) : withRequestDeadline(read, signal);
  };
  const allowed = (error: CatalogFeedError | null) => error?.retryAt === null || error?.retryAt === undefined || Date.now() >= error.retryAt;
  const finishPage = (result: PublicPage<T>, expectedPage: number, prior: CatalogFeedSnapshot<T>): CatalogFeedSnapshot<T> => {
    // Each Backend request has its own snapshot. A changed total or overlapping
    // page cannot be silently appended to an older list; require explicit reload.
    if (result.page !== expectedPage || result.limit !== query.limit || (expectedPage > 1 && result.total !== prior.total))
      throw new ApiError('Danh mục đã thay đổi. Hãy tải lại kết quả.', 409);
    const items = expectedPage === 1 ? [...result.items] : [...prior.items, ...result.items];
    if (new Set(items.map(item => item.id)).size !== items.length || (items.length < result.total && result.items.length !== result.limit))
      throw new ApiError('Danh mục đã thay đổi. Hãy tải lại kết quả.', 409);
    // Validate cross-page domain invariants before publishing appended rows.
    // A conflict must enter the normal retry path, never throw during render.
    options.validateItems?.(items);
    return { phase: 'READY', items: Object.freeze(items), total: result.total, page: result.page, limit: result.limit,
      hasMore: result.page * result.limit < result.total, isLoadingMore: false, error: null, moreError: null };
  };
  function start(): Promise<void> {
    if (disposed) return Promise.resolve();
    const lease = ++revision, target = Object.freeze({ ...query, page: 1 });
    controller?.abort();
    const ticket = new AbortController(); controller = ticket;
    morePending = null;
    // Defer the actual loader until the pending handle is installed, including
    // synchronous loaders/validation failures and duplicate button presses.
    const operation = Promise.resolve().then(() => current(lease) ? load(target, lease, ticket.signal) : null).then(result => {
      if (result && current(lease)) publish(finishPage(result, 1, snapshot));
    }).catch(reason => { if (current(lease)) publish({ ...blank('ERROR'), error: feedError(reason) }); }).finally(() => {
      if (current(lease)) initialPending = null;
      if (controller === ticket) controller = null;
    });
    initialPending = operation;
    publish(blank('LOADING'));
    return operation;
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { if (!disposed) listeners.add(listener); return () => { listeners.delete(listener); }; },
    initialize: (): Promise<void> => initialPending ?? (snapshot.phase === 'IDLE' ? start() : Promise.resolve()),
    setQuery: (input: unknown): Promise<void> => {
      if (disposed) return Promise.resolve();
      let next: Q;
      try { next = options.normalize(input); }
      catch (reason) { ++revision; controller?.abort(); controller = null; validQuery = false; initialPending = null; morePending = null; publish({ ...blank('ERROR'), error: feedError(reason) }); return Promise.resolve(); }
      const same = JSON.stringify(next) === JSON.stringify(query);
      if (same && snapshot.phase !== 'IDLE' && snapshot.phase !== 'ERROR') return initialPending ?? Promise.resolve();
      query = next; validQuery = true;
      if (same && !allowed(snapshot.error)) return Promise.resolve();
      return start();
    },
    reload: (): Promise<void> => {
      if (disposed || !validQuery || !allowed(snapshot.error) || !allowed(snapshot.moreError)) return Promise.resolve();
      if (initialPending) return initialPending;
      return start();
    },
    loadMore: (): Promise<void> => {
      if (disposed) return Promise.resolve();
      if (morePending) return morePending;
      if (snapshot.phase !== 'READY' || !snapshot.hasMore || !allowed(snapshot.moreError) || snapshot.moreError?.status === 409) return Promise.resolve();
      const lease = revision, prior = snapshot, page = prior.page + 1, target = Object.freeze({ ...query, page });
      const ticket = new AbortController(); controller = ticket;
      const operation = Promise.resolve().then(() => current(lease) ? load(target, lease, ticket.signal) : null).then(result => {
        if (result && current(lease)) publish(finishPage(result, page, prior));
      }).catch(reason => { if (current(lease)) publish({ ...prior, isLoadingMore: false, moreError: feedError(reason) }); }).finally(() => {
        if (current(lease)) morePending = null;
        if (controller === ticket) controller = null;
      });
      morePending = operation;
      publish({ ...prior, isLoadingMore: true, moreError: null });
      return operation;
    },
    dispose: () => { if (!disposed) { disposed = true; ++revision; controller?.abort(); controller = null; initialPending = null; morePending = null; listeners.clear(); } },
  });
}
