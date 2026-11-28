import { savedServicesApi } from '../api/savedServices';
import { captureApiSession, getApiSession, isApiSessionCurrent, SessionChangedError, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { FavoriteError, FavoriteMutationResult, FavoriteState, FavoritesSnapshot } from '../types/favorites';
import { catalogId } from '../utils/catalogContract';
import { savedServiceIds } from '../utils/savedServiceContract';
import { ApiError } from '../utils/requestError';

type ReadTicket = { id: string; lease: SessionLease; epoch: number; version: number; reconcile: boolean; promise: Promise<void>; resolve: () => void; batch?: ReadBatch };
type ReadBatch = { tickets: ReadTicket[]; controller: AbortController };
type WriteTicket = { promise: Promise<FavoriteMutationResult>; lease: SessionLease; phase: 'MUTATING' | 'UNCERTAIN' | 'ERROR'; error: FavoriteError | null; result?: FavoriteMutationResult };
type Delay = { owner: SessionLease; timer: ReturnType<typeof setTimeout>; resolve: () => void };
type Watch = { lease: SessionLease };
type ReadLane = { epoch: number; running: number; scheduled: boolean };
const sameLease = (a: SessionLease, b: SessionLease) => a.generation === b.generation && a.userId === b.userId && a.sessionId === b.sessionId;
const copyLease = (value: SessionLease): SessionLease => Object.freeze({ generation: value.generation, userId: value.userId, sessionId: value.sessionId });
const safeError = (reason: unknown) => reason instanceof ApiError ? new ApiError(reason.message, reason.status, undefined, reason.retryAfterMs)
  : new ApiError('Chưa cập nhật được dịch vụ đã lưu. Vui lòng thử lại.', 0);
const errorView = (error: ApiError): FavoriteError => Object.freeze({ message: error.message, status: error.status,
  retryAt: error.retryAfterMs === undefined ? null : Date.now() + error.retryAfterMs });
const state = (phase: FavoriteState['phase'], saved: FavoriteState['saved'], error: FavoriteError | null = null, isRefreshing = false): FavoriteState =>
  Object.freeze({ phase, saved, error, isRefreshing });

export function createCustomerFavorites() {
  let active = false, epoch = 0, lease = captureApiSession(), unsubscribe: (() => void) | null = null;
  let entries: Record<string, FavoriteState> = {}, lane: ReadLane = { epoch, running: 0, scheduled: false };
  const listeners = new Set<() => void>(), watches = new Map<string, Set<Watch>>(), reads = new Map<string, ReadTicket>(), queue = new Map<string, ReadTicket>(),
    writes = new Map<string, WriteTicket>(), versions = new Map<string, number>(), batches = new Set<ReadBatch>(), delays = new Set<Delay>();
  const makeSnapshot = (): FavoritesSnapshot => Object.freeze({ phase: !active ? 'IDLE' : getApiSession() ? 'ACTIVE' : 'GUEST', lease, epoch,
    entries: active ? Object.freeze(entries) : Object.freeze({}) });
  let snapshot = makeSnapshot();
  const publish = (next: Record<string, FavoriteState>) => { entries = next; snapshot = makeSnapshot(); for (const listener of listeners) listener(); };
  const credentialCurrent = (expected: SessionLease) => sameLease(lease, expected) && isApiSessionCurrent(expected) && Boolean(getApiSession());
  const current = (expected: SessionLease, expectedEpoch: number, reconcile = false) => (active || reconcile) && epoch === expectedEpoch && credentialCurrent(expected);
  const observed = (id: string) => [...(watches.get(id) ?? [])].some(watch => sameLease(watch.lease, lease) && isApiSessionCurrent(watch.lease));
  const cancelRead = (id: string) => { const ticket = reads.get(id); if (ticket) { reads.delete(id); if (queue.get(id) === ticket) queue.delete(id); ticket.resolve();
    if (ticket.batch && ticket.batch.tickets.every(item => reads.get(item.id) !== item)) ticket.batch.controller.abort();
  } };
  const prune = (id: string) => {
    if ((!active || !observed(id)) && !writes.has(id)) { cancelRead(id); versions.delete(id); if (entries[id]) { const next = { ...entries }; delete next[id]; publish(next); } }
  };
  const canRetry = (id: string) => { const deadline = entries[id]?.error?.retryAt; return deadline === null || deadline === undefined || Date.now() >= deadline; };
  function armDrain() {
    const target = lane;
    if (target.scheduled || (!active && !writes.size) || !getApiSession()) return;
    target.scheduled = true;
    void Promise.resolve().then(() => { target.scheduled = false; if (lane === target) drain(target); });
  }
  function drain(target: ReadLane) {
    while ((active || writes.size) && lane === target && target.running < 4 && queue.size) {
      const tickets: ReadTicket[] = [];
      for (const ticket of queue.values()) {
        if (!current(ticket.lease, ticket.epoch, ticket.reconcile) || reads.get(ticket.id) !== ticket || (!observed(ticket.id) && !ticket.reconcile)) { cancelRead(ticket.id); continue; }
        queue.delete(ticket.id); tickets.push(ticket);
        if (tickets.length === 100) break;
      }
      if (!tickets.length) break;
      target.running++;
      const batch: ReadBatch = { tickets, controller: new AbortController() };
      for (const ticket of tickets) ticket.batch = batch;
      batches.add(batch);
      const timeout = setTimeout(() => batch.controller.abort(), 15000);
      let onAbort!: () => void;
      const cancelled = new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(new ApiError('Không tải được trạng thái dịch vụ. Vui lòng thử lại.', 0));
        batch.controller.signal.addEventListener('abort', onAbort, { once: true });
      });
      const owner = tickets[0].lease, readEpoch = tickets[0].epoch;
      const complete = (result: readonly (boolean | null)[] | null, error?: ApiError) => {
        const next = { ...entries };
        let changed = false;
        for (const [index, ticket] of tickets.entries()) {
          if (reads.get(ticket.id) !== ticket) continue;
          reads.delete(ticket.id);
          if (current(owner, readEpoch, ticket.reconcile) && (versions.get(ticket.id) ?? 0) === ticket.version && (observed(ticket.id) || ticket.reconcile)) {
            next[ticket.id] = result ? state(result[index] === null ? 'UNAVAILABLE' : 'READY', result[index]) : state('ERROR', undefined, errorView(error!)); changed = true;
            const writer = writes.get(ticket.id);
            if (result && ticket.reconcile && writer && credentialCurrent(writer.lease))
              writer.result = Object.freeze({ serviceId: ticket.id, saved: result[index], outcome: 'RECONCILED' });
          }
        }
        if (changed) publish(next);
        for (const ticket of tickets) ticket.resolve();
      };
      void Promise.race([savedServicesApi.status(tickets.map(ticket => ticket.id), owner, { signal: batch.controller.signal }), cancelled])
        .then(result => complete(result.items.map(item => item.saved))).catch(reason => complete(null, safeError(reason))).finally(() => {
          clearTimeout(timeout); batch.controller.signal.removeEventListener('abort', onAbort); batches.delete(batch);
          target.running--; if (lane === target) armDrain();
        });
    }
  }
  function requestRead(ids: readonly string[], expected: SessionLease, options: { force?: boolean; background?: boolean; reconcile?: boolean } = {}): Promise<void> {
    expected = copyLease(expected);
    if (!current(expected, epoch, options.reconcile)) return Promise.resolve();
    const pending: Promise<void>[] = [], next = { ...entries };
    let changed = false;
    for (const id of ids) {
      if ((!observed(id) && !options.reconcile) || (writes.has(id) && !options.reconcile) || !canRetry(id)) continue;
      const existing = reads.get(id);
      if (existing) { pending.push(existing.promise); continue; }
      if (!options.force && entries[id]) continue;
      let resolve!: () => void;
      const promise = new Promise<void>(done => { resolve = done; });
      const ticket: ReadTicket = { id, lease: expected, epoch, version: versions.get(id) ?? 0, reconcile: Boolean(options.reconcile), promise, resolve };
      reads.set(id, ticket); queue.set(id, ticket); pending.push(promise);
      const prior = entries[id];
      next[id] = options.background && prior?.phase === 'READY' ? state('READY', prior.saved, null, true)
        : state(options.reconcile ? 'UNCERTAIN' : 'LOADING', undefined);
      changed = true;
    }
    armDrain();
    if (changed) publish(next);
    return Promise.all(pending).then(() => undefined);
  }
  function reset() {
    epoch++; lease = captureApiSession(); lane = { epoch, running: 0, scheduled: false };
    for (const batch of batches) batch.controller.abort();
    for (const ticket of reads.values()) ticket.resolve();
    reads.clear(); queue.clear(); versions.clear();
    // A view restart cancels reads; an accepted command belongs to its exact
    // credential until it settles. Only a credential change discards that work.
    for (const [id, writer] of writes) if (!credentialCurrent(writer.lease)) writes.delete(id);
    for (const delay of delays) if (!credentialCurrent(delay.owner)) { clearTimeout(delay.timer); delays.delete(delay); delay.resolve(); }
    const pendingEntries: Record<string, FavoriteState> = {};
    for (const [id, writer] of writes) pendingEntries[id] = writer.result
      ? state(writer.result.saved === null ? 'UNAVAILABLE' : 'READY', writer.result.saved) : state(writer.phase, undefined, writer.error);
    publish(pendingEntries);
    if (active && getApiSession()) {
      const ids = [...watches.keys()].filter(observed);
      for (let offset = 0; offset < ids.length; offset += 100) void requestRead(ids.slice(offset, offset + 100), lease);
    }
    maybeUnsubscribe();
  }
  function maybeUnsubscribe() { if (!active && !writes.size) { unsubscribe?.(); unsubscribe = null; } }
  function ensureSubscription() { unsubscribe ??= subscribeApiSession(() => { if (!sameLease(captureApiSession(), lease)) reset(); }); }
  function retryDelay(owner: SessionLease, deadline: number | null): Promise<void> {
    if (deadline === null || Date.now() >= deadline || !credentialCurrent(owner)) return Promise.resolve();
    return new Promise(resolve => {
      let delay: Delay;
      const done = () => { delays.delete(delay); resolve(); };
      delay = { owner, resolve: done, timer: setTimeout(done, deadline - Date.now()) }; delays.add(delay);
    });
  }
  function assertAuthority(expected: SessionLease) {
    if (!isApiSessionCurrent(expected) || !sameLease(expected, lease)) throw new SessionChangedError();
    if (!getApiSession()) throw new ApiError('Vui lòng đăng nhập để lưu dịch vụ.', 403);
    if (!active) throw new ApiError('Danh sách dịch vụ đã lưu chưa sẵn sàng.', 409);
  }
  function toggle(serviceId: string, expected: SessionLease): Promise<FavoriteMutationResult> {
    let id: string;
    try { expected = copyLease(expected); id = catalogId(serviceId, 400); assertAuthority(expected); }
    catch (reason) { return Promise.reject(reason); }
    const existing = writes.get(id);
    if (existing) return existing.promise;
    const prior = entries[id];
    if (prior?.phase !== 'READY' || typeof prior.saved !== 'boolean' || !canRetry(id)) return Promise.reject(new ApiError('Hãy tải lại trạng thái dịch vụ trước khi cập nhật.', 409));
    const saved = !prior.saved;
    versions.set(id, (versions.get(id) ?? 0) + 1); cancelRead(id);
    let ticket: WriteTicket;
    const promise = Promise.resolve().then(() => {
      if (!credentialCurrent(expected)) throw new SessionChangedError();
      return saved ? savedServicesApi.save(id, expected) : savedServicesApi.remove(id, expected);
    }).then(ack => {
      if (!credentialCurrent(expected)) throw new SessionChangedError();
      ticket.result = Object.freeze({ serviceId: id, saved: ack.saved, outcome: 'ACKNOWLEDGED' });
      if (active) publish({ ...entries, [id]: state('READY', ack.saved) });
      return ticket.result;
    }).catch(async reason => {
      if (!credentialCurrent(expected)) throw new SessionChangedError();
      const error = safeError(reason), uncertain = error.status === 0 || error.status >= 500;
      ticket.phase = uncertain ? 'UNCERTAIN' : 'ERROR'; ticket.error = errorView(error);
      if (active) publish({ ...entries, [id]: state(ticket.phase, undefined, ticket.error) });
      if (uncertain) {
        await retryDelay(expected, ticket.error.retryAt);
        while (credentialCurrent(expected)) {
          const readEpoch = epoch;
          await requestRead([id], expected, { force: true, reconcile: true });
          if (!credentialCurrent(expected)) throw new SessionChangedError();
          if (ticket.result) return ticket.result;
          if (readEpoch !== epoch) continue;
          const fresh = entries[id];
          if (fresh?.phase === 'READY' || fresh?.phase === 'UNAVAILABLE') return Object.freeze({ serviceId: id, saved: fresh.saved as boolean | null, outcome: 'RECONCILED' as const });
          break;
        }
        if (!credentialCurrent(expected)) throw new SessionChangedError();
      }
      throw error;
    }).finally(() => { if (writes.get(id) === ticket) { writes.delete(id); prune(id); } maybeUnsubscribe(); });
    ticket = { lease: expected, phase: 'MUTATING', error: null, promise }; writes.set(id, ticket);
    publish({ ...entries, [id]: state('MUTATING', prior.saved) });
    return promise;
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => {
      if (active) return;
      active = true;
      ensureSubscription();
      reset();
    },
    stop: () => { if (active) { active = false; reset(); } },
    watch: (serviceIds: readonly string[], expected: SessionLease): (() => void) => {
      expected = copyLease(expected);
      const ids = savedServiceIds(serviceIds);
      if (!isApiSessionCurrent(expected) || !sameLease(expected, lease)) return () => {};
      const token: Watch = { lease: expected };
      for (const id of ids) { const set = watches.get(id) ?? new Set<Watch>(); set.add(token); watches.set(id, set); }
      if (active) {
        const next = { ...entries }; let changed = false;
        for (const id of ids) { const writer = writes.get(id); if (writer && !next[id]) { next[id] = writer.result
          ? state(writer.result.saved === null ? 'UNAVAILABLE' : 'READY', writer.result.saved) : state(writer.phase, undefined, writer.error); changed = true; } }
        if (changed) publish(next);
      }
      void requestRead(ids, expected);
      return () => { for (const id of ids) { const set = watches.get(id); set?.delete(token); if (!set?.size) watches.delete(id); prune(id); } };
    },
    refresh: (serviceIds: readonly string[], expected: SessionLease) => requestRead(savedServiceIds(serviceIds), expected, { force: true, background: true }),
    retry: (serviceIds: readonly string[], expected: SessionLease) => requestRead(savedServiceIds(serviceIds), expected, { force: true }),
    toggle,
  });
}
export const customerFavorites = createCustomerFavorites();
