import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { PublicResourceLoader, PublicResourceSnapshot } from '../types/publicResource';

export function useDiscoveryResource<T>(fetcher: PublicResourceLoader<T>, enabled = true) {
  // Keep fetcher stable with useCallback; a different resource gets a new binding
  // during render, before an old response or old data can appear under its ID.
  const cooldown = useMemo(createPublicResourceCooldown, []);
  const resource = useMemo(() => createPublicResource(fetcher, cooldown), [fetcher, cooldown]);
  const snapshot = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot);
  const scope = useMemo(() => ({ active: false }), [resource, enabled]);
  const rendered = useRef(scope); rendered.current = scope;
  useEffect(() => {
    scope.active = enabled;
    if (enabled) resource.start(); else resource.stop();
    return () => { scope.active = false; resource.stop(); };
  }, [resource, enabled, scope]);
  const reload = useMemo(() => () => scope.active ? resource.reload() : Promise.resolve(), [resource, scope]);
  const isCurrent = useMemo(() => (receipt: T | undefined) => rendered.current === scope && scope.active && receipt !== undefined
    && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt, [resource, scope]);
  const visible: PublicResourceSnapshot<T> = enabled ? snapshot : { phase: 'SUSPENDED', data: undefined, error: null };
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', reload, isCurrent }), [visible, reload, isCurrent]);
}
