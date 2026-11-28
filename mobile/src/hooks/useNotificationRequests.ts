import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { createNotificationRequests } from '../context/notificationRequests';
import { createPublicResourceCooldown } from '../context/publicResource';
import type { CustomerNotification, NotificationState } from '../types/notifications';
import { customerCan } from '../utils/customerSession';
import type { ApiError } from '../utils/requestError';

export function useNotificationRequests(enabled = true, focused = true, state: NotificationState = 'all') {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const [, expire] = useState(0);
  const native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), [epoch, setEpoch] = useState(0);
  const live = useRef<ReturnType<typeof createNotificationRequests> | null>(null);
  useEffect(() => {
    let active = true;
    const update = (next: string | null) => { if (!active) return; native.current = { state: next, epoch: native.current.epoch + 1 }; live.current?.deactivate(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); live.current?.deactivate(); };
  }, []);
  useEffect(() => {
    const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>, active = true;
    const arm = () => { timer = setTimeout(() => { if (!active || !isApiSessionCurrent(lease)) return; if (Date.now() >= expiry) { live.current?.deactivate(); expire(value => value + 1); } else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => { active = false; clearTimeout(timer); };
  }, [session]);
  const foreground = focused && native.current.state === 'active' && AppState.currentState === 'active' && native.current.epoch === epoch;
  const allowed = enabled && foreground && customerCan(session, 'notification.self');
  const scope = useMemo(() => ({ active: false }), [state, lease.generation, lease.userId, lease.sessionId, epoch, allowed, enabled, focused]);
  const rendered = useRef(scope); rendered.current = scope;
  const currentView = () => rendered.current === scope && scope.active && focused && native.current.epoch === epoch
    && native.current.state === 'active' && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const cooldowns = useMemo(() => ({ read: createPublicResourceCooldown(), marker: createPublicResourceCooldown() }), [lease.userId]);
  const controller = useMemo(() => createNotificationRequests(lease, state, () => currentView() && allowed, cooldowns), [scope, cooldowns]);
  live.current = controller;
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { scope.active = true; if (allowed) controller.activate(); return () => { scope.active = false; controller.deactivate(); }; }, [scope, controller, allowed]);
  const actions = useMemo(() => Object.freeze({
    currentView,
    reload: () => currentView() ? controller.reload(snapshot) : Promise.resolve(),
    loadMore: () => currentView() ? controller.loadMore(snapshot) : Promise.resolve(),
    markRead: (row: CustomerNotification, onDone?: () => void, onError?: (error: ApiError) => void) => currentView() ? controller.markRead(snapshot, row, onDone, onError) : Promise.resolve(),
    markAllRead: (onError?: (error: ApiError) => void) => currentView() ? controller.markAllRead(snapshot, onError) : Promise.resolve(),
  }), [scope, controller, snapshot]);
  return useMemo(() => Object.freeze({ ...snapshot, state, busy: snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING' || snapshot.isLoadingMore || snapshot.marking !== null,
    ...actions }), [snapshot, state, actions]);
}
