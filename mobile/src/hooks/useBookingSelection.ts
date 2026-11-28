import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { bookingSelectionApi } from '../api/bookingSelection';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { CustomerBookingIntent } from '../navigation/customerTypes';
import type { PublicBookingSelection } from '../types/bookingSelection';
import type { PublicResourceLoader } from '../types/publicResource';
import { bookingSelectionIntent } from '../utils/bookingSelectionContract';
import { ApiError } from '../utils/requestError';

const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
const invalidView = Object.freeze({ phase: 'ERROR' as const, data: undefined, error: Object.freeze({ status: 400, message: 'Lựa chọn đặt lịch không hợp lệ. Vui lòng chọn lại.', retryAt: null }) });

export function useBookingSelection(input: CustomerBookingIntent | undefined, enabled = true) {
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
  let request: CustomerBookingIntent | undefined, invalid = false;
  if (input !== undefined) { try { request = bookingSelectionIntent(input); } catch { invalid = true; } }
  const key = request ? JSON.stringify(request) : undefined;
  const allowed = Boolean(enabled && input !== undefined && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, epoch, allowed, invalid]); rendered.current = binding;
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const fetcher = useMemo<PublicResourceLoader<PublicBookingSelection>>(() => async options => {
    const current = () => rendered.current === binding && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
    const abandoned = () => new ApiError('Lượt chọn dịch vụ đặt lịch đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted || !request) throw abandoned();
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try {
      const data = await bookingSelectionApi.resolve(request, { signal: controller.signal, isCurrent: current });
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      return data;
    } catch (reason) { if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned(); throw reason; }
    finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [binding]);
  const resource = useMemo(() => createPublicResource(fetcher, cooldown), [fetcher, cooldown]);
  const snapshot = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot);
  const scope = useMemo(() => ({ active: false }), [resource, allowed, invalid]);
  useEffect(() => { scope.active = allowed && !invalid; if (scope.active) resource.start(); else resource.stop(); return () => { scope.active = false; resource.stop(); }; }, [resource, scope, allowed, invalid]);
  const actions = useMemo(() => {
    const current = () => rendered.current === binding && scope.active && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
    return Object.freeze({ reload: () => current() ? resource.reload() : Promise.resolve(),
      isCurrent: (receipt: PublicBookingSelection | undefined) => current() && receipt !== undefined && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt });
  }, [scope, resource, binding, epoch]);
  const visible = !allowed ? suspended : invalid ? invalidView : snapshot;
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...actions }), [visible, actions]);
}
