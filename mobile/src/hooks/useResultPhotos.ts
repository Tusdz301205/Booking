import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { PublicServiceDetail } from '../types/catalogDetail';
import type { PublicResultPhoto } from '../types/media';
import { createCatalogBinding } from '../context/catalogBinding';
import { createDetailPages } from '../context/detailPages';
import type { DetailPageSnapshot } from '../context/detailPages';
import { createPublicResourceCooldown } from '../context/publicResource';

type Source = Readonly<{ primary: PublicServiceDetail; isCurrent: (primary: PublicServiceDetail | undefined) => boolean }>;
const suspended = Object.freeze({ phase: 'SUSPENDED' as const, items: Object.freeze([]) as readonly PublicResultPhoto[], total: null, page: 0, limit: 20,
  hasMore: false, isLoadingMore: false, error: null, moreError: null });
const noSubscription = () => () => {}, getSuspended = () => suspended;
export function useResultPhotos(source: Source | undefined, enabled = true) {
  const native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), [epoch, setEpoch] = useState(0);
  const activeBinding = useRef<ReturnType<typeof createCatalogBinding<PublicResultPhoto>> | null>(null);
  useEffect(() => {
    let active = true;
    const update = (state: string | null) => { if (!active) return; native.current = { state, epoch: native.current.epoch + 1 }; activeBinding.current?.deactivate(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); activeBinding.current?.deactivate(); };
  }, []);
  const primary = source?.primary, parentCheck = source?.isCurrent;
  const parentCurrent = () => { try { return primary !== undefined && primary.kind === 'service' && parentCheck?.(primary) === true; } catch { return false; } };
  const allowed = Boolean(enabled && parentCurrent() && native.current.state === 'active' && AppState.currentState === 'active' && native.current.epoch === epoch);
  const scope = useMemo(() => ({ active: false }), [primary, parentCheck, allowed, epoch]), rendered = useRef(scope); rendered.current = scope;
  const current = () => rendered.current === scope && scope.active && parentCurrent() && native.current.state === 'active' && AppState.currentState === 'active' && native.current.epoch === epoch;
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const binding = useMemo(() => allowed && primary ? createCatalogBinding<PublicResultPhoto>(() => createDetailPages('results', primary, cooldown, current)) : null, [scope, cooldown]);
  activeBinding.current = binding;
  const snapshot = useSyncExternalStore<DetailPageSnapshot<PublicResultPhoto>>(binding?.subscribe ?? noSubscription, binding?.getSnapshot ?? getSuspended, binding?.getSnapshot ?? getSuspended);
  useEffect(() => { scope.active = Boolean(binding); binding?.activate(); return () => { scope.active = false; binding?.deactivate(); }; }, [binding, scope]);
  const actions = useMemo(() => ({
    reload: () => current() && binding ? binding.reload() : Promise.resolve(),
    // A failed later page must not resurrect older result URLs from a stale
    // prefix. Restart at page1 after any page error, preserving endpoint cooldown.
    loadMore: () => current() && binding ? binding.getSnapshot().moreError ? binding.reload() : binding.loadMore() : Promise.resolve(),
    isCurrent: (photo: PublicResultPhoto | undefined) => current() && photo !== undefined && binding?.getSnapshot().phase === 'READY'
      && !binding.getSnapshot().error && !binding.getSnapshot().moreError && binding.getSnapshot().items.includes(photo),
  }), [binding, scope]);
  const visible = !allowed ? suspended : snapshot.error || snapshot.moreError ? { ...snapshot, items: suspended.items } : snapshot;
  return useMemo(() => Object.freeze({ ...visible, isLoading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...actions }), [visible, actions]);
}
