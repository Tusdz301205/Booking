import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createVenuePhotoCooldown, createVenuePhotos, venuePhotoIds } from '../context/venuePhotos';
import type { VenuePhoto } from '../context/venuePhotos';

export function useVenuePhotos(ids: readonly string[], enabled = true, proof?: object) {
  let key: string;
  try { key = JSON.stringify(venuePhotoIds(ids)); } catch { key = 'INVALID_VENUES'; }
  // The gallery endpoint cooldown belongs to this consumer, including temporary
  // empty IDs while a Service query refreshes. It is not reset by a new key.
  const cooldown = useMemo(createVenuePhotoCooldown, []);
  const binding = useMemo(() => createVenuePhotos(ids, cooldown), [key, cooldown]);
  // A newly proven Service page must revalidate its photos even if React
  // batched away the intermediate loading render and Branch IDs are unchanged.
  const scope = useMemo(() => ({ active: false }), [binding, enabled, proof]);
  const snapshot = useSyncExternalStore(binding.subscribe, binding.getSnapshot, binding.getSnapshot);
  useEffect(() => { scope.active = enabled; if (enabled) binding.start(); return () => { scope.active = false; binding.stop(); }; }, [binding, enabled, scope]);
  const actions = useMemo(() => Object.freeze({
    reload: () => scope.active ? binding.reload() : Promise.resolve(),
    reportFailure: (id: string, expected: VenuePhoto) => { if (scope.active) binding.reportFailure(id, expected); },
  }), [binding, scope]);
  const visible = enabled && (scope.active || snapshot.phase === 'ERROR') ? snapshot
    : { phase: 'IDLE' as const, entries: Object.freeze({}) as Readonly<Record<string, VenuePhoto>>, error: null };
  return useMemo(() => Object.freeze({ ...visible, isLoading: enabled && (visible.phase === 'IDLE' || visible.phase === 'LOADING'), ...actions }), [visible, enabled, actions]);
}
