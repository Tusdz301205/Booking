import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { ownReviewsApi } from '../api/ownReviews';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { PurchasedBookingDetail } from '../types/bookingHistory';
import type { OwnBookingReview } from '../types/ownReviews';
import type { PublicResourceLoader } from '../types/publicResource';
import { ownReviewBooking } from '../utils/ownReviewContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Source = Readonly<{ booking: PurchasedBookingDetail; isCurrent: (booking: PurchasedBookingDetail | undefined) => boolean }>;
const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
const invalidProof = Object.freeze({ phase: 'ERROR' as const, data: undefined, error: Object.freeze({ status: 409,
  message: 'Cần tải lại lịch hẹn trước khi xem đánh giá.', retryAt: null }) });

export function useOwnReview(source: Source | undefined, enabled = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const [, expireAuthorization] = useState(0);
  useEffect(() => {
    const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (Date.now() >= expiry) expireAuthorization(value => value + 1); else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => clearTimeout(timer);
  }, [session]);
  const native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), flights = useRef(new Set<AbortController>());
  const rendered = useRef<object | null>(null), [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    const update = (state: string | null) => {
      if (!active) return; native.current = { state, epoch: native.current.epoch + 1 };
      for (const controller of flights.current) controller.abort(); flights.current.clear(); setEpoch(native.current.epoch);
    };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); for (const controller of flights.current) controller.abort(); flights.current.clear(); };
  }, []);
  const parentBooking = source?.booking, parentCheck = source?.isCurrent;
  const parentCurrent = () => { try { return parentBooking !== undefined && parentCheck?.(parentBooking) === true; } catch { return false; } };
  let captured: PurchasedBookingDetail | undefined, key: string | undefined, invalid = false;
  if (source !== undefined) {
    try {
      captured = ownReviewBooking(source.booking);
      // No contact/prices in the resource key; exact source identity is also
      // bound below, including replacement proof for the same Booking/version.
      key = JSON.stringify([captured.id, captured.version, captured.status, captured.items.map(unit => [unit.id, unit.staffId, unit.serviceId,
        unit.serviceNameSnapshot, unit.variantNameSnapshot, unit.comboNameSnapshot, unit.selectionOrder, unit.unitOrdinal])]);
    } catch { invalid = true; }
  }
  const allowed = Boolean(enabled && source !== undefined && customerCan(session, 'customer.review') && parentCurrent()
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, parentBooking, parentCheck, lease.generation, lease.userId, lease.sessionId, epoch, allowed, invalid]);
  rendered.current = binding;
  const currentIdentity = () => isApiSessionCurrent(lease) && customerCan(getApiSession(), 'customer.review') && parentCurrent()
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const fetcher = useMemo<PublicResourceLoader<OwnBookingReview>>(() => async options => {
    const current = () => rendered.current === binding && currentIdentity(), abandoned = () => new ApiError('Lượt xem đánh giá đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted || !captured) throw abandoned();
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try {
      const data = await ownReviewsApi.booking(captured, lease, { signal: controller.signal });
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned(); return data;
    } catch (error) { if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned(); throw error; }
    finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [binding]);
  const resource = useMemo(() => createPublicResource(fetcher, cooldown), [fetcher, cooldown]);
  const snapshot = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot), scope = useMemo(() => ({ active: false }), [resource, allowed, invalid]);
  useEffect(() => { scope.active = allowed && !invalid; if (scope.active) resource.start(); else resource.stop(); return () => { scope.active = false; resource.stop(); }; }, [resource, scope, allowed, invalid]);
  const actions = useMemo(() => {
    const current = () => rendered.current === binding && scope.active && currentIdentity();
    return Object.freeze({ reload: () => current() ? resource.reload() : Promise.resolve(),
      // Exact current read receipt only. Never a claim that the server state is
      // unchanged, nor settlement/permission to discard an UNKNOWN command.
      isCurrent: (receipt: OwnBookingReview | undefined): receipt is OwnBookingReview => current() && receipt !== undefined
        && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt });
  }, [scope, resource, binding]);
  const visible = !allowed ? suspended : invalid ? invalidProof : snapshot;
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...actions }), [visible, actions]);
}
