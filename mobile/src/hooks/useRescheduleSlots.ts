import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { rescheduleSlotsApi } from '../api/rescheduleSlots';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { PurchasedBookingDetail } from '../types/bookingHistory';
import type { OwnRescheduleSlots, RescheduleSlotsQuery } from '../types/rescheduleSlots';
import type { PublicBookingSlot } from '../types/bookingAvailability';
import type { PublicResourceLoader } from '../types/publicResource';
import { purchasedBookingDetail } from '../utils/bookingHistoryContract';
import { rescheduleSlotsProof, rescheduleSlotsQuery } from '../utils/rescheduleSlotsContract';
import { createBookingSlotClock, MAX_SLOT_TIMER, readBookingMonotonic } from '../utils/bookingSlotClock';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Source = Readonly<{ booking: PurchasedBookingDetail; isCurrent: (booking: PurchasedBookingDetail | undefined) => boolean }>;
const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
const invalidView = (status: 400 | 409) => Object.freeze({ phase: 'ERROR' as const, data: undefined, error: Object.freeze({ status,
  message: status === 400 ? 'Ngày xem giờ dời lịch chưa hợp lệ.' : 'Cần tải lại lịch hẹn trước khi xem giờ dời lịch.', retryAt: null }) });
const invalidDate = invalidView(400), invalidProof = invalidView(409);
const unavailable = Object.freeze({ slotTime: 'UNAVAILABLE' as const, slots: undefined, expiredSlotCount: null, estimatedServerTime: null, nextDelayMs: null });

export function useRescheduleSlots(source: Source | undefined, date: string | undefined, enabled = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const [, expireAuthorization] = useState(0);
  useEffect(() => {
    const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (Date.now() >= expiry) expireAuthorization(value => value + 1); else arm(); }, Math.min(MAX_SLOT_TIMER, Math.max(1, expiry - Date.now()))); };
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
  let captured: PurchasedBookingDetail | undefined, query: RescheduleSlotsQuery | undefined, key: string | undefined, invalid: 400 | 409 | undefined;
  if (source !== undefined && date !== undefined) {
    try { captured = purchasedBookingDetail(parentBooking); const proof = rescheduleSlotsProof(captured); query = rescheduleSlotsQuery({ date, expectedBookingVersion: proof.version }); key = JSON.stringify([query, proof]); }
    catch (error) { invalid = error instanceof ApiError && error.status === 400 ? 400 : 409; }
  }
  const allowed = Boolean(enabled && source !== undefined && date !== undefined && customerCan(session, 'customer.booking') && parentCurrent()
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, parentBooking, parentCheck, lease.generation, lease.userId, lease.sessionId, epoch, allowed, invalid]);
  rendered.current = binding;
  const currentIdentity = () => isApiSessionCurrent(lease) && customerCan(getApiSession(), 'customer.booking') && parentCurrent()
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const timings = useMemo(() => new WeakMap<OwnRescheduleSlots, ReturnType<typeof createBookingSlotClock>>(), []), [, tick] = useState(0);
  const fetcher = useMemo<PublicResourceLoader<OwnRescheduleSlots>>(() => async options => {
    const current = () => rendered.current === binding && currentIdentity(), abandoned = () => new ApiError('Lượt xem giờ dời lịch đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted || !captured || !query) throw abandoned();
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try {
      const requestedAt = readBookingMonotonic(), data = await rescheduleSlotsApi.list(captured, query.date, lease, { signal: controller.signal });
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      timings.set(data, createBookingSlotClock(data, requestedAt)); return data;
    } catch (error) { if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned(); throw error; }
    finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [binding, timings]);
  const resource = useMemo(() => createPublicResource(fetcher, cooldown), [fetcher, cooldown]);
  const snapshot = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot), scope = useMemo(() => ({ active: false }), [resource, allowed, invalid]);
  useEffect(() => { scope.active = allowed && invalid === undefined; if (scope.active) resource.start(); else resource.stop(); return () => { scope.active = false; resource.stop(); }; }, [resource, scope, allowed, invalid]);
  const actions = useMemo(() => {
    const current = () => rendered.current === binding && scope.active && currentIdentity();
    const isCurrent = (receipt: OwnRescheduleSlots | undefined): receipt is OwnRescheduleSlots => current() && receipt !== undefined && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt;
    return Object.freeze({ reload: () => current() ? resource.reload() : Promise.resolve(), isCurrent,
      // Advisory snapshot membership/time only; commands revalidate policy and
      // availability. Never use this as a reservation or approval receipt.
      canSelect: (receipt: OwnRescheduleSlots | undefined, slot: PublicBookingSlot | undefined) => isCurrent(receipt) && timings.get(receipt)?.canSelect(slot) === true });
  }, [scope, resource, binding, timings]);
  const visible = !allowed ? suspended : invalid === 400 ? invalidDate : invalid === 409 ? invalidProof : snapshot;
  const clock = visible.data ? timings.get(visible.data) : undefined, time = clock ? clock.snapshot() : unavailable;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (!visible.data || !clock || !actions.isCurrent(visible.data)) return;
      const time = clock.snapshot(); if (time.slotTime === 'UNKNOWN') { tick(value => value + 1); return; }
      if (time.nextDelayMs !== null) timer = setTimeout(() => { if (actions.isCurrent(visible.data)) { tick(value => value + 1); arm(); } }, Math.min(MAX_SLOT_TIMER, time.nextDelayMs));
    };
    arm(); return () => { if (timer !== undefined) clearTimeout(timer); };
  }, [visible.data, clock, actions, time.slotTime, time.expiredSlotCount]);
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...time, ...actions }), [visible, time, actions]);
}
