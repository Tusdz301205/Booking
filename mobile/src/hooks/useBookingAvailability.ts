import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { bookingAvailabilityApi } from '../api/bookingAvailability';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { BookingAvailabilityInput, PublicBookingAvailability, PublicBookingSlot } from '../types/bookingAvailability';
import type { PublicPricePreview } from '../types/pricePreview';
import type { PublicResourceLoader } from '../types/publicResource';
import { bookingAvailabilityInput, bookingAvailabilityProof } from '../utils/bookingAvailabilityContract';
import { ApiError } from '../utils/requestError';
import { createBookingSlotClock, MAX_SLOT_TIMER, readBookingMonotonic } from '../utils/bookingSlotClock';

const invalidView = (status: 400 | 409) => Object.freeze({ phase: 'ERROR' as const, data: undefined, error: Object.freeze({ status,
  message: status === 400 ? 'Lựa chọn hoặc ngày xem giờ trống không hợp lệ.' : 'Cần cập nhật giá cho lựa chọn trước khi xem giờ trống.', retryAt: null }) });
const invalidInput = invalidView(400), invalidProof = invalidView(409);
const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
const unavailableSlots = Object.freeze({ slotTime: 'UNAVAILABLE' as const, slots: undefined, expiredSlotCount: null, estimatedServerTime: null, nextDelayMs: null });

export function useBookingAvailability(input: BookingAvailabilityInput | undefined, quote: PublicPricePreview | undefined, enabled = true) {
  const native = useRef<{ state: string | null; epoch: number }>({ state: AppState.currentState, epoch: 0 });
  const flights = useRef(new Set<AbortController>()), rendered = useRef<object | null>(null), [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    const update = (state: string | null) => {
      if (!active) return;
      native.current = { state, epoch: native.current.epoch + 1 };
      for (const controller of flights.current) controller.abort();
      flights.current.clear(); setEpoch(native.current.epoch);
    };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); for (const controller of flights.current) controller.abort(); flights.current.clear(); };
  }, []);
  let request: BookingAvailabilityInput | undefined, captured: PublicPricePreview | undefined, invalid: 400 | 409 | undefined;
  if (input !== undefined) {
    try { request = bookingAvailabilityInput(input); } catch { invalid = 400; }
    if (request && quote !== undefined) { try { captured = bookingAvailabilityProof(request, quote); } catch { invalid = 409; } }
  }
  const key = request && captured ? JSON.stringify([request, captured]) : undefined;
  const allowed = Boolean(enabled && input !== undefined && quote !== undefined && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, quote, epoch, allowed, invalid]);
  // Fail closed at a new render, before passive cleanup can revoke old reads.
  rendered.current = binding;
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const timings = useMemo(() => new WeakMap<PublicBookingAvailability, ReturnType<typeof createBookingSlotClock>>(), []);
  const [, setTick] = useState(0);
  const fetcher = useMemo<PublicResourceLoader<PublicBookingAvailability>>(() => async options => {
    const current = () => rendered.current === binding && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
    const abandoned = () => new ApiError('Lượt xem giờ trống đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted || !request || !captured) throw abandoned();
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try {
      const requestedAt = readBookingMonotonic();
      const data = await bookingAvailabilityApi.list(request, captured, { signal: controller.signal });
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      timings.set(data, createBookingSlotClock(data, requestedAt));
      return data;
    } catch (reason) {
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      throw reason;
    } finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [binding, timings]);
  const resource = useMemo(() => createPublicResource(fetcher, cooldown), [fetcher, cooldown]);
  const snapshot = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot);
  const scope = useMemo(() => ({ active: false }), [resource, allowed, invalid]);
  useEffect(() => {
    scope.active = allowed && invalid === undefined;
    if (scope.active) resource.start(); else resource.stop();
    return () => { scope.active = false; resource.stop(); };
  }, [resource, scope, allowed, invalid]);
  const actions = useMemo(() => {
    const current = () => rendered.current === binding && scope.active && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
    const isCurrent = (receipt: PublicBookingAvailability | undefined): receipt is PublicBookingAvailability => current() && receipt !== undefined && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt;
    return Object.freeze({ reload: () => current() ? resource.reload() : Promise.resolve(),
      // Identity/lifecycle check only. Consumers must still check slot membership
      // and time; this does not reserve availability or guarantee it is unexpired.
      isCurrent,
      canSelect: (receipt: PublicBookingAvailability | undefined, slot: PublicBookingSlot | undefined) => isCurrent(receipt) && timings.get(receipt)?.canSelect(slot) === true });
  }, [scope, resource, epoch, binding, timings]);
  const visible = !allowed ? suspended : invalid === 400 ? invalidInput : invalid === 409 ? invalidProof : snapshot;
  const clock = visible.data ? timings.get(visible.data) : undefined;
  const time = clock ? clock.snapshot() : unavailableSlots;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (!visible.data || !clock || !actions.isCurrent(visible.data)) return;
      const time = clock.snapshot();
      if (time.slotTime === 'UNKNOWN') { setTick(value => value + 1); return; }
      if (time.nextDelayMs !== null) timer = setTimeout(() => {
        if (actions.isCurrent(visible.data)) { setTick(value => value + 1); arm(); }
      }, Math.min(MAX_SLOT_TIMER, time.nextDelayMs));
    };
    arm(); return () => { if (timer !== undefined) clearTimeout(timer); };
  }, [visible.data, clock, actions, time.slotTime, time.expiredSlotCount]);
  // data remains the captured receipt; slots/time form the guarded projection.
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...time, ...actions }), [visible, actions, time]);
}
