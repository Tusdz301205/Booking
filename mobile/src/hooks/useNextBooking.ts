import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { captureApiSession, getApiSession, getApiSessionGeneration, subscribeApiSession } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { createNextBooking } from '../context/nextBooking';
import { customerCan } from '../utils/customerSession';

export function useNextBooking(enabled = true) {
  const auth = useAuth(), focused = useIsFocused();
  useSyncExternalStore(subscribeApiSession, getApiSessionGeneration, getApiSessionGeneration);
  const lease = captureApiSession(), session = getApiSession();
  const allowed = enabled && focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn && customerCan(session, 'customer.booking')
    && auth.user?.id === session?.user.id && auth.user?.sessionId === session?.sessionId;
  const binding = useMemo(() => createNextBooking(lease), [lease.generation, lease.userId, lease.sessionId]);
  const scope = useMemo(() => ({ active: false }), [binding, allowed]);
  const snapshot = useSyncExternalStore(binding.subscribe, binding.getSnapshot, binding.getSnapshot);
  useEffect(() => { scope.active = allowed; if (allowed) binding.start(); return () => { scope.active = false; binding.stop(); }; }, [binding, allowed, scope]);
  const reload = useMemo(() => () => allowed && scope.active ? binding.reload() : Promise.resolve(), [allowed, binding, scope]);
  return useMemo(() => Object.freeze({
    ...(allowed ? snapshot : { phase: auth.phase === 'GUEST' && !session ? 'GUEST' as const : 'SUSPENDED' as const,
      booking: undefined, total: null, error: null }),
    isLoading: allowed && (snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING'),
    reload,
  }), [allowed, snapshot, auth.phase, session, reload]);
}
