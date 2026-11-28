import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createCatalogBinding } from '../context/catalogBinding';
import { createDetailPages, detailPageApplicable } from '../context/detailPages';
import { createPublicResourceCooldown } from '../context/publicResource';
import type { PublicCatalogDetail } from '../types/catalogDetail';
import type { DetailPageItems, DetailPageSlot, DetailPageSnapshot } from '../context/detailPages';

const suspended = Object.freeze({ phase: 'SUSPENDED' as const, items: Object.freeze([]), total: null, page: 0, limit: 20,
  hasMore: false, isLoadingMore: false, error: null, moreError: null });
const noSubscription = () => () => {};
const getSuspended = () => suspended;

export function useDetailPages<S extends DetailPageSlot>(slot: S, primary: PublicCatalogDetail | undefined, enabled = true) {
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const allowed = Boolean(enabled && primary && detailPageApplicable(slot, primary));
  // New primary proof revalidates even unchanged IDs. Optional pages must never
  // retain old options or images underneath refreshed primary metadata.
  const binding = useMemo(() => allowed && primary ? createCatalogBinding<DetailPageItems[S]>(() => createDetailPages(slot, primary, cooldown)) : null,
    [allowed, primary, slot, cooldown]);
  const snapshot = useSyncExternalStore<DetailPageSnapshot<DetailPageItems[S]>>(binding?.subscribe ?? noSubscription, binding?.getSnapshot ?? getSuspended, binding?.getSnapshot ?? getSuspended);
  const scope = useMemo(() => ({ active: false }), [binding]);
  useEffect(() => {
    scope.active = Boolean(binding); binding?.activate();
    return () => { scope.active = false; binding?.deactivate(); };
  }, [binding, scope]);
  const actions = useMemo(() => ({ reload: () => scope.active && binding ? binding.reload() : Promise.resolve(),
    loadMore: () => scope.active && binding ? binding.loadMore() : Promise.resolve() }), [binding, scope]);
  return useMemo(() => Object.freeze({ ...snapshot, isLoading: snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING', ...actions }), [snapshot, actions]);
}
