import { bookingsApi } from '../api/bookings';
import { getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { NextBookingError, NextBookingSnapshot } from '../types/nextBooking';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

const MAX_TIMER = 2147483647;
const empty = (): NextBookingSnapshot => Object.freeze({ phase: 'IDLE', booking: undefined, total: null, error: null });
const viewError = (reason: unknown): NextBookingError => Object.freeze({
  message: reason instanceof ApiError ? reason.message : 'Chưa tải được lịch hẹn kế tiếp. Vui lòng thử lại.',
  status: reason instanceof ApiError ? reason.status : 0,
  retryAt: reason instanceof ApiError && reason.retryAfterMs !== undefined ? Date.now() + reason.retryAfterMs : null,
});
export function createNextBooking(lease: SessionLease) {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId }), idle = empty();
  let snapshot = idle, active = false, revision = 0, pending: Promise<void> | null = null, controller: AbortController | null = null;
  let unsubscribe: (() => void) | null = null, boundaryTimer: ReturnType<typeof setTimeout> | null = null, readTimer: ReturnType<typeof setTimeout> | null = null;
  let lastBoundary: string | null = null, lastError: NextBookingError | null = null;
  const listeners = new Set<() => void>();
  const credentialCurrent = () => isApiSessionCurrent(owner) && customerCan(getApiSession(), 'customer.booking');
  const current = (version: number) => active && revision === version && credentialCurrent();
  const publish = (next: NextBookingSnapshot) => { snapshot = Object.freeze(next); for (const listener of listeners) listener(); };
  const clearBoundary = () => { if (boundaryTimer !== null) clearTimeout(boundaryTimer); boundaryTimer = null; };
  const cancel = () => { ++revision; if (readTimer !== null) clearTimeout(readTimer); readTimer = null;
    controller?.abort(); controller = null; pending = null; clearBoundary(); };
  const allowed = () => lastError?.retryAt == null || Date.now() >= lastError.retryAt;
  function armBoundary(version: number) {
    clearBoundary();
    const booking = snapshot.booking;
    if (!current(version) || snapshot.phase !== 'READY' || !booking) return;
    const key = `${booking.id}:${booking.startAt}`, start = Date.parse(booking.startAt);
    if (key === lastBoundary) return;
    const remaining = start - Date.now();
    boundaryTimer = setTimeout(() => {
      boundaryTimer = null;
      if (!current(version)) return;
      if (Date.now() < start) { armBoundary(version); return; }
      // A device clock ahead of the server may still receive this same future
      // row. Revalidate it once, then rely on focus/pull instead of a hot loop.
      lastBoundary = key;
      void reload();
    }, Math.min(MAX_TIMER, Math.max(1000, remaining)));
  }
  function reload(): Promise<void> {
    if (!active || !credentialCurrent() || !allowed()) return Promise.resolve();
    if (pending) return pending;
    cancel();
    const version = revision, readController = new AbortController(); controller = readController;
    let timer: ReturnType<typeof setTimeout> | undefined, onAbort: (() => void) | undefined;
    const operation = Promise.resolve().then(async () => {
      if (!current(version)) return;
      const cancelled = new Promise<never>((_, reject) => {
        onAbort = () => reject(new ApiError('Yêu cầu tải lịch hẹn đã dừng hoặc quá thời gian.', 0));
        readController.signal.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => readController.abort(), 15000);
        readTimer = timer;
      });
      try {
        const result = await Promise.race([bookingsApi.next(owner, { signal: readController.signal }), cancelled]);
        if (!current(version)) return;
        lastError = null;
        publish({ phase: 'READY', booking: result.booking, total: result.total, error: null });
        if (current(version)) armBoundary(version);
      } catch (reason) {
        if (current(version)) { lastError = viewError(reason); publish({ phase: 'ERROR', booking: undefined, total: null, error: lastError }); }
      } finally {
        clearTimeout(timer);
        if (readTimer === timer) readTimer = null;
        if (onAbort) readController.signal.removeEventListener('abort', onAbort);
        if (controller === readController) controller = null;
      }
    }).finally(() => { if (pending === operation) pending = null; });
    pending = operation;
    publish({ phase: 'LOADING', booking: undefined, total: null, error: null });
    return operation;
  }
  function stop() {
    active = false; cancel(); unsubscribe?.(); unsubscribe = null; publish(idle);
  }
  return Object.freeze({
    getSnapshot: () => credentialCurrent() ? snapshot : idle,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => {
      if (active || !credentialCurrent()) return;
      active = true;
      unsubscribe = subscribeApiSession(() => { if (!credentialCurrent()) stop(); });
      if (!allowed()) publish({ phase: 'ERROR', booking: undefined, total: null, error: lastError });
      else void reload();
    },
    stop, reload,
  });
}
