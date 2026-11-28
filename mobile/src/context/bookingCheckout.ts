import { bookingCreateApi, BookingCreateError } from '../api/bookingCreate';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { BookingCreateAttempt, BookingCreateInput, BookingCreateOutcome } from '../types/bookingCreate';
import type { BookingCheckoutSnapshot } from '../types/bookingCheckout';
import { customerCan } from '../utils/customerSession';
import { ApiError, SessionChangedError } from '../utils/requestError';

// This store must be retained by its caller through an uncertain checkout.
// start/stop control subscriptions, not command creation or automatic retries.
export function createBookingCheckout() {
  type Flight = { promise: Promise<void>; finish: () => void; controller: AbortController; timer: ReturnType<typeof setTimeout> | null;
    lease: SessionLease; dispatched: boolean; uncertain: boolean };
  const listeners = new Set<() => void>();
  let active = false, lifetime = 0, off: (() => void) | undefined, attempt: BookingCreateAttempt | undefined, flight: Flight | null = null, retryAt: number | null = null;
  const blank = (): BookingCheckoutSnapshot => Object.freeze({ phase: 'IDLE', locked: false, input: undefined, receipt: undefined, error: null, retryAt });
  let snapshot = blank();
  const suspended = Object.freeze({ phase: 'SUSPENDED' as const, locked: false, input: undefined, receipt: undefined, error: null, retryAt: null });
  const suspendedLocked = Object.freeze({ ...suspended, locked: true });
  const owner = () => {
    const session = getApiSession();
    return active && session !== null && customerCan(session, 'customer.booking') && (!attempt || attempt.ownerUserId === session.user.id);
  };
  const notify = () => { for (const listener of listeners) listener(); };
  const publish = (value: BookingCheckoutSnapshot) => { snapshot = Object.freeze(value); notify(); };
  const finish = (ticket: Flight) => {
    if (ticket.timer !== null) clearTimeout(ticket.timer);
    if (flight === ticket) flight = null;
    ticket.finish();
  };
  const fail = (ticket: Flight, reason: unknown, forced?: BookingCreateOutcome) => {
    if (flight !== ticket) return;
    const error = reason instanceof BookingCreateError ? reason : new BookingCreateError(forced ?? 'UNKNOWN', reason);
    const outcome = ticket.uncertain ? 'UNKNOWN' : forced ?? error.outcome;
    if (error.retryAfterMs !== undefined) retryAt = Math.max(retryAt ?? 0, Math.min(Number.MAX_SAFE_INTEGER, Date.now() + error.retryAfterMs));
    // Finish before notifying: an observer may request reset/retry immediately.
    finish(ticket);
    publish({ phase: outcome === 'UNKNOWN' ? 'UNKNOWN' : 'REJECTED', locked: outcome === 'UNKNOWN', input: attempt?.input, receipt: undefined,
      error: Object.freeze({ status: error.status, message: error.message, outcome }), retryAt });
  };
  const abandon = (reason: ApiError) => {
    if (!flight) return;
    const ticket = flight; ticket.controller.abort(); fail(ticket, reason, ticket.dispatched ? 'UNKNOWN' : 'NOT_SENT');
  };
  const launch = (): Promise<void> => {
    if (flight) return flight.promise;
    if (!attempt || !owner() || retryAt !== null && retryAt > Date.now()) return Promise.resolve();
    const savedAttempt = attempt, lease = captureApiSession();
    let done!: () => void; const promise = new Promise<void>(resolve => { done = resolve; });
    const ticket: Flight = { promise, finish: done, controller: new AbortController(), timer: null, lease, dispatched: false, uncertain: snapshot.phase === 'UNKNOWN' };
    flight = ticket;
    publish({ phase: 'SUBMITTING', locked: true, input: savedAttempt.input, receipt: undefined, error: null, retryAt });
    void Promise.resolve().then(async () => {
      if (flight !== ticket) return;
      if (!owner() || !isApiSessionCurrent(lease)) { abandon(new SessionChangedError()); return; }
      ticket.timer = setTimeout(() => { if (flight === ticket) abandon(new ApiError('Đặt lịch quá lâu. Hãy thử lại cùng yêu cầu để kiểm tra kết quả.', 408)); }, 15000);
      ticket.dispatched = true;
      try {
        const receipt = await bookingCreateApi.submit(savedAttempt, { signal: ticket.controller.signal });
        if (flight !== ticket) return;
        if (!owner() || !isApiSessionCurrent(lease)) { abandon(new SessionChangedError()); return; }
        finish(ticket);
        publish({ phase: 'CREATED', locked: true, input: savedAttempt.input, receipt, error: null, retryAt });
      } catch (reason) { fail(ticket, reason); }
    });
    return promise;
  };
  return Object.freeze({
    getSnapshot: (): BookingCheckoutSnapshot => owner() ? snapshot : attempt ? suspendedLocked : suspended,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => {
      if (active) return;
      active = true;
      off = subscribeApiSession(() => { if (flight && !isApiSessionCurrent(flight.lease)) abandon(new SessionChangedError()); notify(); });
      notify();
    },
    stop: () => { active = false; ++lifetime; off?.(); off = undefined; abandon(new ApiError('Lượt đặt lịch đã đóng. Hãy kiểm tra kết quả trước khi đặt lại.', 0)); notify(); },
    bind: (source: SessionLease = captureApiSession()) => {
      const lease = Object.freeze({ generation: source.generation, userId: source.userId, sessionId: source.sessionId }), capturedLifetime = lifetime;
      const current = () => capturedLifetime === lifetime && isApiSessionCurrent(lease) && owner();
      return Object.freeze({
        confirm: (input: BookingCreateInput): Promise<void> => {
          if (!current()) return Promise.resolve();
          if (flight) return flight.promise;
          if (snapshot.phase !== 'IDLE' || retryAt !== null && retryAt > Date.now()) return Promise.resolve();
          try { attempt = bookingCreateApi.prepare(input); }
          catch (reason) {
            const error = reason instanceof BookingCreateError ? reason : new BookingCreateError('NOT_SENT', reason);
            publish({ phase: 'REJECTED', locked: false, input: undefined, receipt: undefined, error: Object.freeze({ status: error.status, message: error.message, outcome: 'NOT_SENT' }), retryAt });
            return Promise.resolve();
          }
          return launch();
        },
        retry: (): Promise<void> => current() && (snapshot.phase === 'UNKNOWN' || snapshot.phase === 'REJECTED' || snapshot.phase === 'SUBMITTING') ? launch() : Promise.resolve(),
        reset: (): boolean => {
          if (!current() || flight || snapshot.phase === 'UNKNOWN' || snapshot.phase === 'SUBMITTING') return false;
          attempt = undefined; publish(blank()); return true;
        },
      });
    },
  });
}
