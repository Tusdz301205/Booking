import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { recurringPreviewApi } from '../api/recurringPreview';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { RecurringPreview, RecurringPreviewInput } from '../types/recurringPreview';
import type { PublicResourceLoader } from '../types/publicResource';
import { catalogId } from '../utils/catalogContract';
import { recurringPreviewInput } from '../utils/recurringPreviewContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
const invalidView = Object.freeze({ phase: 'ERROR' as const, data: undefined, error: Object.freeze({ status: 400,
  message: 'Lựa chọn xem lịch định kỳ không hợp lệ. Vui lòng chọn lại.', retryAt: null }) });

export function useRecurringPreview(input: RecurringPreviewInput | undefined, expectedBusinessId: string | undefined, proof: object | undefined, enabled = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const authenticated = customerCan(session, 'customer.booking'), [, expireAuthorization] = useState(0);
  useEffect(() => {
    const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (Date.now() >= expiry) expireAuthorization(value => value + 1); else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => clearTimeout(timer);
  }, [session]);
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
  let request: RecurringPreviewInput | undefined, businessId: string | undefined, invalid = false;
  try { if (input !== undefined) request = recurringPreviewInput(input); if (expectedBusinessId !== undefined) businessId = catalogId(expectedBusinessId, 400); } catch { invalid = true; }
  const key = request ? JSON.stringify(request) : undefined;
  const allowed = Boolean(enabled && input !== undefined && expectedBusinessId !== undefined && proof && authenticated
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, businessId, proof, lease.generation, lease.userId, lease.sessionId, epoch, allowed, invalid]);
  rendered.current = binding;
  const currentIdentity = () => isApiSessionCurrent(lease) && customerCan(getApiSession(), 'customer.booking')
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const fetcher = useMemo<PublicResourceLoader<RecurringPreview>>(() => async options => {
    const current = () => rendered.current === binding && currentIdentity();
    const abandoned = () => new ApiError('Lượt xem lịch định kỳ đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted || !request || !businessId) throw abandoned();
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try {
      const data = await recurringPreviewApi.preview(request, businessId, lease, { signal: controller.signal });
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
    const current = () => rendered.current === binding && scope.active && currentIdentity();
    return Object.freeze({ reload: () => current() ? resource.reload() : Promise.resolve(),
      // View identity only: no reservation, expiry guarantee or create authority.
      isCurrent: (receipt: RecurringPreview | undefined) => current() && receipt !== undefined && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt });
  }, [scope, resource, binding]);
  const visible = !allowed ? suspended : invalid ? invalidView : snapshot;
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...actions }), [visible, actions]);
}
