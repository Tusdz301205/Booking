import type { PublicResourceLoader, PublicResourceSnapshot } from '../types/publicResource';
import type { CatalogFeedError } from '../utils/catalogFeed';
import { ApiError } from '../utils/requestError';

const failure = (reason: unknown): CatalogFeedError => Object.freeze({
  message: reason instanceof ApiError ? reason.message : 'Chưa tải được chi tiết. Vui lòng thử lại.',
  status: reason instanceof ApiError ? reason.status : 0,
  retryAt: reason instanceof ApiError && reason.retryAfterMs !== undefined ? Date.now() + reason.retryAfterMs : null,
});
export function createPublicResourceCooldown() {
  let error: CatalogFeedError | null = null;
  return Object.freeze({ get: () => error, remember: (next: CatalogFeedError) => {
    if (next.retryAt !== null && (error?.retryAt == null || next.retryAt > error.retryAt)) error = next;
  } });
}

// Public reads belong to this loader/view, independently of Customer credentials.
export function createPublicResource<T>(load: PublicResourceLoader<T>, cooldown = createPublicResourceCooldown()) {
  type Flight = { revision: number; controller: AbortController; timer: ReturnType<typeof setTimeout> | null; cancel: () => void; promise: Promise<void> };
  const listeners = new Set<() => void>(), abandoned = Symbol('abandoned');
  const blank = (phase: PublicResourceSnapshot<T>['phase']): PublicResourceSnapshot<T> => Object.freeze({ phase, data: undefined, error: null });
  let active = false, revision = 0, flight: Flight | null = null, snapshot = blank('IDLE');
  const notify = () => { for (const listener of listeners) listener(); };
  const publish = (value: PublicResourceSnapshot<T>) => { snapshot = Object.freeze(value); notify(); };
  const current = (ticket: Flight) => active && revision === ticket.revision && flight === ticket;
  const clearTimer = (ticket: Flight) => { if (ticket.timer !== null) { clearTimeout(ticket.timer); ticket.timer = null; } };

  function reload(): Promise<void> {
    if (!active) return Promise.resolve();
    if (flight) return flight.promise;
    const blocked = cooldown.get();
    if (blocked?.retryAt != null && blocked.retryAt > Date.now()) {
      // Observers may call reload while handling this notification. Repeating
      // the same blocked state must not synchronously notify them again.
      if (snapshot.phase !== 'ERROR' || snapshot.error !== blocked) publish({ phase: 'ERROR', data: undefined, error: blocked });
      return Promise.resolve();
    }
    let finish!: () => void, cancel!: () => void;
    const promise = new Promise<void>(resolve => { finish = resolve; });
    const cancelled = new Promise<typeof abandoned>(resolve => { cancel = () => resolve(abandoned); });
    const ticket: Flight = { revision: ++revision, controller: new AbortController(), timer: null, cancel, promise };
    flight = ticket;
    publish(blank('LOADING'));
    void Promise.resolve().then(async () => {
      try {
        if (!current(ticket)) return;
        const deadline = new Promise<never>((_resolve, reject) => {
          ticket.timer = setTimeout(() => {
            reject(new ApiError('Tải chi tiết quá lâu. Vui lòng thử lại.', 408)); ticket.controller.abort();
          }, 15000);
        });
        const request = Promise.resolve().then<T | typeof abandoned>(() => current(ticket) ? load({ signal: ticket.controller.signal }) : abandoned);
        const data = await Promise.race([request, deadline, cancelled]);
        if (!current(ticket) || data === abandoned) return;
        if (data === undefined) throw new ApiError('Dữ liệu chi tiết chưa hợp lệ. Vui lòng thử lại.', 502);
        publish({ phase: 'READY', data, error: null });
      } catch (reason) {
        if (current(ticket)) { const error = failure(reason); cooldown.remember(error); publish({ phase: 'ERROR', data: undefined, error }); }
      } finally {
        clearTimer(ticket); if (flight === ticket) flight = null; finish();
      }
    });
    return promise;
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => { if (!active) { active = true; void reload(); } },
    stop: () => {
      active = false; ++revision;
      const prior = flight; flight = null;
      if (prior) { clearTimer(prior); prior.cancel(); prior.controller.abort(); }
      snapshot = blank('IDLE'); notify();
    },
    reload,
  });
}
