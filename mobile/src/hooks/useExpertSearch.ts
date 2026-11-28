import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createExpertSearch, expertTargets } from '../context/expertSearch';
import type { SearchVenue } from '../types/catalogView';

export function useExpertSearch(venues: readonly SearchVenue[], enabled: boolean) {
  let key: string;
  try { key = JSON.stringify(expertTargets(enabled ? venues : [])); } catch { key = 'INVALID_EXPERT_TARGETS'; }
  const binding = useMemo(() => createExpertSearch(enabled ? venues : []), [key, enabled]);
  const snapshot = useSyncExternalStore(binding.subscribe, binding.getSnapshot, binding.getSnapshot);
  useEffect(() => { if (enabled) binding.start(); return binding.stop; }, [binding, enabled]);
  return useMemo(() => Object.freeze({ ...snapshot, isLoading: enabled && (snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING'),
    reload: binding.reload, loadMore: binding.loadMore }), [snapshot, binding, enabled]);
}
