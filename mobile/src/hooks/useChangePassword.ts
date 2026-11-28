import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { authApi } from '../api/auth';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';
import type { CatalogFeedError } from '../utils/catalogFeed';

type Snapshot = Readonly<{ phase: 'IDLE' | 'PENDING' | 'REJECTED' | 'UNKNOWN' | 'ACKNOWLEDGED'; error: CatalogFeedError | null }>;
const idle: Snapshot = Object.freeze({ phase: 'IDLE', error: null });
const sameIdentity = (a: SessionLease, b: SessionLease) => a.userId === b.userId && a.sessionId === b.sessionId;
const failure = (error: ApiError): CatalogFeedError => Object.freeze({ status: error.status, message: error.message, retryAt: error.retryAfterMs == null ? null : Date.now() + error.retryAfterMs });
export function createPasswordChange() {
  const listeners = new Set<() => void>(); let snapshot = idle, owner: SessionLease | null = null, acknowledged: SessionLease | null = null, serial = 0;
  type Flight = { serial: number; scope: object; controller: AbortController; dispatched: boolean; timer: ReturnType<typeof setTimeout> | null; cancel: () => void; promise: Promise<void> };
  let flight: Flight | null = null;
  const publish = (value: Snapshot) => { snapshot = Object.freeze(value); for (const listener of listeners) listener(); };
  const observable = () => snapshot.phase === 'ACKNOWLEDGED' ? acknowledged !== null && isApiSessionCurrent(acknowledged) && getApiSession() === null
    : owner !== null && sameIdentity(owner, captureApiSession()) && customerCan(getApiSession(), 'account.self');
  function abandon(scope: object) {
    const ticket = flight; if (!ticket || ticket.scope !== scope) return;
    if (ticket.timer !== null) clearTimeout(ticket.timer); ticket.timer = null;
    ticket.controller.abort(); ticket.cancel();
    if (ticket.serial === serial && snapshot.phase === 'PENDING') publish(ticket.dispatched
      ? { phase: 'UNKNOWN', error: failure(new ApiError('Chưa xác minh được kết quả đổi mật khẩu. Hãy đăng nhập lại để kiểm tra.', 0)) } : idle);
  }
  function submit(lease: SessionLease, scope: object, currentView: () => boolean, currentPassword: string, newPassword: string): Promise<void> {
    const captured = Object.freeze({ ...lease });
    if (!currentView() || !isApiSessionCurrent(captured) || !customerCan(getApiSession(), 'account.self')) return Promise.resolve();
    if (owner && sameIdentity(owner, captured)) {
      if (flight) return flight.promise;
      if (snapshot.phase === 'UNKNOWN' || snapshot.phase === 'ACKNOWLEDGED' || snapshot.error?.retryAt != null && snapshot.error.retryAt > Date.now()) return Promise.resolve();
    } else if (flight) abandon(flight.scope);
    if (typeof currentPassword !== 'string' || currentPassword.length < 1 || currentPassword.length > 128 || typeof newPassword !== 'string' || newPassword.length < 10 || newPassword.length > 128)
      return Promise.reject(new ApiError('Mật khẩu hiện tại không được trống; mật khẩu mới cần từ 10 đến 128 ký tự.', 400));
    owner = captured; acknowledged = null;
    let cancel!: () => void; const cancelled = new Promise<void>(resolve => { cancel = resolve; });
    const ticket: Flight = { serial: ++serial, scope, controller: new AbortController(), dispatched: false, timer: null, cancel, promise: Promise.resolve() }; flight = ticket;
    const request = Promise.resolve().then(async () => {
      if (ticket.controller.signal.aborted || !currentView() || !isApiSessionCurrent(captured)) return;
      ticket.dispatched = true;
      try {
        await authApi.changePassword(currentPassword, newPassword, captured, { signal: ticket.controller.signal });
        const after = captureApiSession();
        if (ticket.serial === serial && getApiSession() === null && after.generation === captured.generation + 1) {
          acknowledged = after; publish({ phase: 'ACKNOWLEDGED', error: null });
        }
      } catch (reason) {
        if (ticket.serial !== serial || !isApiSessionCurrent(captured) || ticket.controller.signal.aborted || snapshot.phase !== 'PENDING') return;
        const error = reason instanceof ApiError ? reason : new ApiError('Chưa xác minh được kết quả đổi mật khẩu. Hãy đăng nhập lại để kiểm tra.', 0);
        publish({ phase: [400, 401, 403, 404, 409, 429].includes(error.status) ? 'REJECTED' : 'UNKNOWN', error: failure(error) });
      }
    });
    ticket.promise = Promise.race([request, cancelled]).finally(() => {
      if (ticket.timer !== null) clearTimeout(ticket.timer); ticket.timer = null;
      if (flight === ticket) { flight = null; if (snapshot.phase === 'PENDING') publish(ticket.dispatched ? { phase: 'UNKNOWN', error: failure(new ApiError('Chưa xác minh được kết quả đổi mật khẩu.', 0)) } : idle); }
    });
    ticket.timer = setTimeout(() => { if (flight !== ticket || snapshot.phase !== 'PENDING') return;
      ticket.controller.abort(); ticket.cancel(); publish({ phase: 'UNKNOWN', error: failure(new ApiError('Đổi mật khẩu quá lâu. Chưa xác minh được kết quả; hãy đăng nhập lại.', 408)) });
    }, 15000);
    publish({ phase: 'PENDING', error: null }); return ticket.promise;
  }
  return Object.freeze({ getSnapshot: () => observable() ? snapshot : idle, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, submit, abandon });
}
export const passwordChange = createPasswordChange();

export function useChangePassword(enabled = true, focused = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), [epoch, setEpoch] = useState(0), [, expire] = useState(0);
  const activeScope = useRef<object | null>(null);
  useEffect(() => { let active = true; const update = (state: string | null) => { if (!active) return;
    native.current = { state, epoch: native.current.epoch + 1 }; if (activeScope.current) passwordChange.abandon(activeScope.current); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); if (activeScope.current) passwordChange.abandon(activeScope.current); };
  }, []);
  useEffect(() => { const expiry = Math.min(...(session?.scopes.map(s => s.expiresAt ? Date.parse(s.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return; let active = true, timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (!active || !isApiSessionCurrent(lease)) return; if (Date.now() >= expiry) { if (activeScope.current) passwordChange.abandon(activeScope.current); expire(n => n + 1); } else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => { active = false; clearTimeout(timer); };
  }, [session]);
  const allowed = enabled && customerCan(session, 'account.self');
  const binding = useMemo(() => ({ active: false }), [session, lease.generation, enabled, allowed, focused, epoch]); activeScope.current = binding;
  const [readyBinding, setReadyBinding] = useState<object | null>(null);
  const rendered = useRef(binding); rendered.current = binding;
  const currentView = () => rendered.current === binding && binding.active && focused && native.current.epoch === epoch && native.current.state === 'active'
    && AppState.currentState === 'active' && isApiSessionCurrent(lease) && getApiSession() === session;
  useEffect(() => {
    binding.active = true;
    // The imperative lifetime guard also needs a committed render so native
    // editable/disabled props do not stay frozen at their initial false state.
    setReadyBinding(binding);
    return () => { binding.active = false; passwordChange.abandon(binding); };
  }, [binding]);
  const snapshot = useSyncExternalStore(passwordChange.subscribe, passwordChange.getSnapshot, passwordChange.getSnapshot);
  const currentState = () => currentView() && passwordChange.getSnapshot() === snapshot;
  return Object.freeze({ ...snapshot, binding, currentView, currentState, allowed,
    canEdit: () => readyBinding === binding && currentState() && allowed && customerCan(getApiSession(), 'account.self') && snapshot.phase !== 'PENDING' && snapshot.phase !== 'UNKNOWN' && snapshot.phase !== 'ACKNOWLEDGED',
    submit: (currentPassword: string, newPassword: string) => currentView() && allowed ? passwordChange.submit(lease, binding, currentView, currentPassword, newPassword) : Promise.resolve(),
  });
}
