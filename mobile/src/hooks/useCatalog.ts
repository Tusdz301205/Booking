import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useCategoryFeed, useSearchFeed } from './useCatalogFeed';
import { useVenuePhotos } from './useVenuePhotos';
import { groupSearchRows, mapCategory } from '../mappers/catalog';
import { comboCatalogApi } from '../api/comboCatalog';
import { createCatalogBinding } from '../context/catalogBinding';
import { createCatalogFeed } from '../utils/catalogFeed';
import type { ComboCardView } from '../types/comboView';

const createHomeComboFeed = () => createCatalogFeed<ComboCardView, Readonly<{ limit: number }>>({
  initial: {}, normalize: () => Object.freeze({ limit: 6 }), load: comboCatalogApi.page,
});
function useHomeCombos() {
  const binding = useMemo(() => createCatalogBinding(createHomeComboFeed), []);
  const snapshot = useSyncExternalStore(binding.subscribe, binding.getSnapshot, binding.getSnapshot);
  useEffect(() => { binding.activate(); return binding.deactivate; }, [binding]);
  return useMemo(() => Object.freeze({ ...snapshot, isLoading: snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING', reload: binding.reload }), [snapshot, binding]);
}
// Preserve the original Home scope: District applies to Service discovery;
// Category and Combo rails are global public HCMC pages. Each rail keeps its
// own honest loading/error/page state instead of swallowing optional failures.
export function useCatalog(districtId?: string, wardId?: string) {
  const serviceFeed = useSearchFeed({ ...(districtId === undefined ? {} : { districtId }), ...(wardId === undefined ? {} : { wardId }), limit: 20, sort: 'name' });
  const categoryFeed = useCategoryFeed({ limit: 20 }), comboFeed = useHomeCombos();
  const grouped = useMemo(() => groupSearchRows(serviceFeed.items), [serviceFeed.items]);
  const photos = useVenuePhotos(grouped.slice(0, 8).map(venue => venue.id), true, serviceFeed.items);
  const scope = useMemo(() => ({ active: false }), [serviceFeed.reload]);
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const venues = useMemo(() => Object.freeze(grouped.map(venue => Object.freeze({ ...venue, photo: photos.entries[venue.id] }))), [grouped, photos.entries]);
  const categories = useMemo(() => Object.freeze(categoryFeed.items.map(mapCategory)), [categoryFeed.items]);
  const reload = useMemo(() => () => scope.active ? Promise.all([serviceFeed.reload(), categoryFeed.reload(), comboFeed.reload()]).then(() => undefined) : Promise.resolve(),
    [scope, serviceFeed.reload, categoryFeed.reload, comboFeed.reload]);
  return useMemo(() => Object.freeze({ venues, categories, combos: comboFeed.items, isLoading: serviceFeed.isLoading, error: serviceFeed.error,
    serviceFeed, categoryFeed, comboFeed, photos, reload }), [venues, categories, comboFeed, serviceFeed, categoryFeed, photos, reload]);
}
