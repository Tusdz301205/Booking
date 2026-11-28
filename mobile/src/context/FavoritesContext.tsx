import React, { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { captureApiSession, getApiSession, isApiSessionCurrent, SessionChangedError } from '../api/client';
import type { SessionLease } from '../api/client';
import type { FavoriteState, FavoritesSnapshot } from '../types/favorites';
import { ApiError } from '../utils/requestError';
import { catalogId } from '../utils/catalogContract';
import { customerFavorites } from './customerFavorites';
import { useAuth } from './AuthContext';

const EMPTY_ENTRIES: Readonly<Record<string, FavoriteState>> = Object.freeze({});
let providers = 0;
function retainFavorites() {
  if (++providers === 1) customerFavorites.start();
  let released = false;
  return () => { if (!released) { released = true; if (--providers === 0) customerFavorites.stop(); } };
}
export function customerFavoriteActions(lease: SessionLease) {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId });
  const assertOwner = () => { if (!isApiSessionCurrent(owner)) throw new SessionChangedError(); };
  return Object.freeze({
    watchFavorites: (ids: readonly string[]) => { if (!isApiSessionCurrent(owner)) return () => {}; return customerFavorites.watch(ids, owner); },
    toggleFavorite: (id: string) => { try { assertOwner(); return customerFavorites.toggle(id, owner); } catch (reason) { return Promise.reject(reason); } },
    retryFavorite: async (id: string) => {
      id = catalogId(id, 400);
      assertOwner(); await customerFavorites.retry([id], owner); assertOwner();
      const entry = customerFavorites.getSnapshot().entries[id];
      if (entry?.phase === 'ERROR' && entry.error) throw new ApiError(entry.error.message, entry.error.status, undefined,
        entry.error.retryAt === null ? undefined : Math.max(0, entry.error.retryAt - Date.now()));
    },
    refreshFavorites: async (ids: readonly string[]) => { assertOwner(); await customerFavorites.refresh(ids, owner); assertOwner(); },
  });
}
type FavoritesContextValue = ReturnType<typeof customerFavoriteActions> & Readonly<{
  phase: FavoritesSnapshot['phase']; authPhase: ReturnType<typeof useAuth>['phase']; lease: SessionLease; epoch: number;
  isGuest: boolean; canObserve: boolean;
  getFavorite: (id: string) => FavoriteState | undefined;
  isFavorite: (id: string) => boolean | undefined;
}>;
const FavoritesContext = createContext<FavoritesContextValue | undefined>(undefined);
export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth(), raw = useSyncExternalStore(customerFavorites.subscribe, customerFavorites.getSnapshot, customerFavorites.getSnapshot), current = captureApiSession();
  const owner = useMemo(() => current, [current.generation, current.userId, current.sessionId]);
  const actions = useMemo(() => customerFavoriteActions(owner), [owner]);
  useEffect(retainFavorites, []);
  const nativeCustomer = getApiSession() !== null, isGuest = auth.phase === 'GUEST' && !nativeCustomer;
  const canObserve = auth.phase === 'AUTHENTICATED' && nativeCustomer;
  const visible = canObserve && raw.phase === 'ACTIVE' && isApiSessionCurrent(raw.lease);
  const entries = visible ? raw.entries : EMPTY_ENTRIES;
  const phase = visible ? 'ACTIVE' : isGuest ? 'GUEST' : 'IDLE';
  const value = useMemo<FavoritesContextValue>(() => Object.freeze({ phase, authPhase: auth.phase, lease: owner, epoch: raw.epoch, isGuest, canObserve, ...actions,
    getFavorite: id => entries[id.toLowerCase()], isFavorite: id => { const entry = entries[id.toLowerCase()]; return (entry?.phase === 'READY' || entry?.phase === 'MUTATING') && typeof entry.saved === 'boolean' ? entry.saved : undefined; } }),
  [phase, auth.phase, owner, raw.epoch, isGuest, canObserve, actions, entries]);
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}
export function useFavorites(): FavoritesContextValue {
  const context = useContext(FavoritesContext);
  if (!context) throw new Error('useFavorites must be used within a FavoritesProvider');
  return context;
}
