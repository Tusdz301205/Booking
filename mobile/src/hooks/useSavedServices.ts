import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { createSavedServicePages } from '../context/savedServicePages';
import type { SavedServiceRow } from '../context/savedServicePages';
import { createPublicResourceCooldown } from '../context/publicResource';
import { useFavorites } from '../context/FavoritesContext';
import { customerFavorites } from '../context/customerFavorites';
import { customerCan } from '../utils/customerSession';

export function useSavedServices(enabled = true, focused = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession(), favorites = useFavorites();
  const [, expire] = useState(0), native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), [epoch, setEpoch] = useState(0);
  const live = useRef<ReturnType<typeof createSavedServicePages> | null>(null);
  useEffect(() => { let active = true;
    const update = (state: string | null) => { if (!active) return; native.current = { state, epoch: native.current.epoch + 1 }; live.current?.deactivate(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); live.current?.deactivate(); };
  }, []);
  useEffect(() => { const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return; let active = true, timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (!active || !isApiSessionCurrent(lease)) return; if (Date.now() >= expiry) { live.current?.deactivate(); expire(value => value + 1); } else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => { active = false; clearTimeout(timer); };
  }, [session]);
  const foreground = focused && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
  const allowed = enabled && foreground && customerCan(session, 'customer.saved');
  const scope = useMemo(() => ({ active: false, pending: new Set<string>() }), [lease.generation, lease.userId, lease.sessionId, epoch, allowed, enabled, focused]);
  const rendered = useRef(scope); rendered.current = scope;
  const currentView = () => rendered.current === scope && scope.active && focused && native.current.epoch === epoch && native.current.state === 'active'
    && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const cooldowns = useMemo(() => ({ list: createPublicResourceCooldown(), branches: createPublicResourceCooldown() }), [lease.userId]);
  const controller = useMemo(() => createSavedServicePages(lease, () => currentView() && allowed, cooldowns), [scope, cooldowns]); live.current = controller;
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { scope.active = true; if (allowed) controller.activate(); return () => { scope.active = false; controller.deactivate(); }; }, [scope, controller, allowed]);
  const idsKey = snapshot.items.map(row => row.id).join(',');
  useEffect(() => { if (!allowed || !favorites.canObserve || !idsKey) return; const ids = idsKey.split(','), releases: (() => void)[] = [];
    for (let offset = 0; offset < ids.length; offset += 100) { const batch = ids.slice(offset, offset + 100); releases.push(favorites.watchFavorites(batch));
      // Other mounted consumers may retain a previously false/unavailable
      // entry. Every freshly purchased list page revalidates its memberships.
      void favorites.refreshFavorites(batch).catch(() => {});
    }
    return () => { for (const off of releases) off(); };
  }, [scope, allowed, idsKey, snapshot.items, favorites.canObserve, favorites.watchFavorites, favorites.refreshFavorites, favorites.epoch]);
  const [warning, setWarning] = useState<Readonly<{ scope: object; message: string }> | null>(null);
  const reload = () => { if (!currentView()) return Promise.resolve(); setWarning(null); return controller.reload(snapshot); };
  const currentRow = (row: SavedServiceRow) => currentView() && controller.isCurrent(snapshot, row);
  const entryFor = (row: SavedServiceRow) => favorites.getFavorite(row.id);
  const remove = async (row: SavedServiceRow) => {
    const entry = entryFor(row);
    if (!currentRow(row) || scope.pending.has(row.id) || !entry || customerFavorites.getSnapshot().entries[row.id] !== entry) return;
    scope.pending.add(row.id);
    try {
      if (entry.phase === 'ERROR') await favorites.retryFavorite(row.id);
      else if (entry.phase === 'READY' && entry.saved === true && !entry.isRefreshing) {
        const result = await favorites.toggleFavorite(row.id);
        if (currentView() && result.outcome === 'RECONCILED') setWarning({ scope, message: result.saved === null ? 'Dịch vụ hiện không còn khả dụng.' : result.saved ? 'Đã kiểm tra lại: dịch vụ vẫn đang được lưu.' : 'Đã kiểm tra lại: dịch vụ hiện không được lưu.' });
      } else if (entry.phase !== 'UNAVAILABLE' && !(entry.phase === 'READY' && entry.saved === false)) return;
      if (currentView()) await controller.reconcile();
    } catch (error) { if (currentView()) setWarning({ scope, message: error instanceof Error ? error.message : 'Chưa cập nhật được dịch vụ đã lưu. Hãy thử lại.' }); }
    finally { scope.pending.delete(row.id); }
  };
  return Object.freeze({ ...snapshot, currentView, currentRow, entryFor, remove, reload,
    canOpen: (row: SavedServiceRow) => currentRow(row) && customerFavorites.getSnapshot().entries[row.id] === entryFor(row)
      && entryFor(row)?.phase === 'READY' && entryFor(row)?.saved === true && !entryFor(row)?.isRefreshing,
    loadMore: () => currentView() ? controller.loadMore(snapshot) : Promise.resolve(),
    warning: warning?.scope === scope ? warning.message : null,
    busy: snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING' || snapshot.isLoadingMore,
  });
}
