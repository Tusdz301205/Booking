import { useEffect, useMemo } from 'react';
import { isApiSessionCurrent, SessionChangedError } from '../api/client';
import { useFavorites } from '../context/FavoritesContext';
import { catalogId } from '../utils/catalogContract';

export function useFavorite(serviceId: string) {
  const id = catalogId(serviceId, 400), favorites = useFavorites();
  const bindingKey = `${id}:${favorites.lease.generation}:${favorites.lease.userId}:${favorites.lease.sessionId}:${favorites.epoch}:${favorites.authPhase}`;
  const scope = useMemo(() => ({ active: true }), [bindingKey]);
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  useEffect(() => favorites.canObserve ? favorites.watchFavorites([id]) : undefined,
    [favorites.watchFavorites, favorites.canObserve, favorites.epoch, id]);
  const actions = useMemo(() => {
    const isCurrent = () => scope.active && isApiSessionCurrent(favorites.lease);
    return Object.freeze({ isCurrent,
      toggle: () => isCurrent() ? favorites.toggleFavorite(id) : Promise.reject(new SessionChangedError()),
      retry: () => isCurrent() ? favorites.retryFavorite(id) : Promise.reject(new SessionChangedError()),
    });
  }, [scope, favorites.lease, favorites.toggleFavorite, favorites.retryFavorite, id]);
  const entry = favorites.getFavorite(id), saved = favorites.isFavorite(id);
  const error = entry?.phase === 'ERROR' ? entry.error : null;
  const unavailable = entry?.phase === 'UNAVAILABLE';
  const ready = favorites.canObserve && favorites.phase === 'ACTIVE' && entry?.phase === 'READY' && typeof saved === 'boolean';
  const pending = !favorites.isGuest && !error && !unavailable && (!ready || entry?.isRefreshing === true);
  return Object.freeze({ bindingKey, ...actions, guest: favorites.isGuest, authPhase: favorites.authPhase, saved, error, unavailable,
    ready, pending, canPress: favorites.isGuest || Boolean(error) || (ready && !pending) });
}
