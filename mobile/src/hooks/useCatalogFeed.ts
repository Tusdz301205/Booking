import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createCatalogBinding } from '../context/catalogBinding';
import type { PublicCatalogFeed } from '../context/catalogBinding';
import { createWardFeed, createBranchFeed, createBusinessFeed, createCategoryFeed, createDistrictFeed, createSearchFeed, createServiceFeed, normalizeBusinessFilters, normalizeCategoryFilters, normalizeDistrictFilters, normalizeServiceFilters } from '../context/publicCatalog';
import type { BusinessQuery, CategoryQuery, DistrictQuery, PublicBusiness, PublicBranchSearchRow, PublicCategory, PublicDistrict, PublicService, ServiceQuery } from '../types/catalog';
import type { CatalogServiceRow } from '../types/catalogView';

function usePublicFeed<T>(factory: (input: unknown) => PublicCatalogFeed<T>, normalize: (input: unknown) => unknown, input: unknown) {
  let query: unknown, error: unknown;
  try { query = normalize(input); } catch (reason) { error = reason; }
  const key = error ? 'INVALID_FILTERS' : JSON.stringify(query);
  // Canonical query identity changes the binding during render, so an old
  // result cannot flash under newly selected filters before effects run.
  const binding = useMemo(() => createCatalogBinding<T>(() => { if (error) throw error; return factory(query); }), [factory, key]);
  const snapshot = useSyncExternalStore(binding.subscribe, binding.getSnapshot, binding.getSnapshot);
  useEffect(() => { binding.activate(); return binding.deactivate; }, [binding]);
  return useMemo(() => Object.freeze({ ...snapshot, isLoading: snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING',
    reload: binding.reload, loadMore: binding.loadMore }), [snapshot, binding]);
}
export const useServiceFeed = (filters: Omit<ServiceQuery, 'page'> = {}) => usePublicFeed<PublicService>(createServiceFeed, normalizeServiceFilters, filters);
export const useSearchFeed = (filters: Omit<ServiceQuery, 'page'> = {}) => usePublicFeed<CatalogServiceRow>(createSearchFeed, normalizeServiceFilters, filters);
export const useCategoryFeed = (filters: Omit<CategoryQuery, 'page'> = {}) => usePublicFeed<PublicCategory>(createCategoryFeed, normalizeCategoryFilters, filters);
export const useBusinessFeed = (filters: Omit<BusinessQuery, 'page'> = {}) => usePublicFeed<PublicBusiness>(createBusinessFeed, normalizeBusinessFilters, filters);
export const useBranchFeed = (filters: Omit<BusinessQuery, 'page'> = {}) => usePublicFeed<PublicBranchSearchRow>(createBranchFeed, normalizeBusinessFilters, filters);
export const useDistrictFeed = (filters: Omit<DistrictQuery, 'page'> = {}) => usePublicFeed<PublicDistrict>(createDistrictFeed, normalizeDistrictFilters, filters);

export const useLocationFeed = (kind: 'ward' | 'district', filters: Omit<DistrictQuery, 'page'> = {}) => usePublicFeed<PublicDistrict>(kind === 'ward' ? createWardFeed : createDistrictFeed, normalizeDistrictFilters, filters);
