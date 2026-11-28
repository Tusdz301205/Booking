import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { pricePreviewApi } from '../api/pricePreview';
import type { PricePreviewInput, PublicPricePreview } from '../types/pricePreview';
import type { PublicResourceLoader } from '../types/publicResource';
import { pricePreviewInput } from '../utils/pricePreviewContract';
import { ApiError } from '../utils/requestError';
import { useDiscoveryResource } from './useDiscoveryResource';

const invalidView = Object.freeze({ phase: 'ERROR' as const, data: undefined,
  error: Object.freeze({ status: 400, message: 'Lựa chọn xem trước giá không hợp lệ. Vui lòng chọn lại.', retryAt: null }), loading: false });

// Proof is a caller-owned lifetime identity, not price/recipe authority. The
// response remains an estimate at serverNow; Booking revalidates it separately.
export function usePricePreview(input: PricePreviewInput | undefined, proof: object | undefined, enabled = true) {
  const native = useRef<{ state: string | null; epoch: number }>({ state: AppState.currentState, epoch: 0 });
  const flights = useRef(new Set<AbortController>()), rendered = useRef<object | null>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    const update = (state: string | null) => {
      if (!active) return;
      native.current = { state, epoch: native.current.epoch + 1 };
      for (const controller of flights.current) controller.abort();
      flights.current.clear();
      setEpoch(native.current.epoch);
    };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); for (const controller of flights.current) controller.abort(); flights.current.clear(); };
  }, []);
  let request: PricePreviewInput | undefined, invalid = false;
  if (input !== undefined) { try { request = pricePreviewInput(input); } catch { invalid = true; } }
  const key = request ? JSON.stringify(request) : undefined;
  const allowed = Boolean(enabled && input !== undefined && proof && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, proof, epoch, allowed, invalid]);
  // A new render revokes old reads/actions before passive cleanup can run.
  rendered.current = binding;
  const fetcher = useMemo<PublicResourceLoader<PublicPricePreview>>(() => async options => {
    const current = () => rendered.current === binding && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
    const abandoned = () => new ApiError('Lượt xem giá đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted) throw abandoned();
    if (!request) throw new ApiError('Lựa chọn xem trước giá không hợp lệ.', 400);
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller);
    options.signal.addEventListener('abort', abort, { once: true });
    try {
      const data = await pricePreviewApi.preview(request, { signal: controller.signal });
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      return data;
    } catch (reason) {
      // Native events and renders revoke work before React cleans up its store.
      // A late429 must not become the next foreground view's cooldown.
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      throw reason;
    } finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [binding]);
  const view = useDiscoveryResource(fetcher, allowed && !invalid);
  const scope = useMemo(() => ({ active: false }), [fetcher, allowed, invalid]);
  useEffect(() => { scope.active = allowed && !invalid; return () => { scope.active = false; }; }, [scope, allowed, invalid]);
  const reload = useMemo(() => () => rendered.current === binding && scope.active && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active' ? view.reload() : Promise.resolve(), [binding, scope, epoch, view.reload]);
  return useMemo(() => Object.freeze({ ...(allowed && invalid ? invalidView : view), reload }), [allowed, invalid, view, reload]);
}
