import { catalogApi } from '../api/catalog';
import { catalogSearchApi } from '../api/catalogSearch';
import { groupSearchRows } from '../mappers/catalog';
import { ApiError } from '../utils/requestError';
import type { PublicBusiness, PublicBranchSearchRow, PublicCategory, PublicDistrict, PublicService } from '../types/catalog';
import type { CatalogServiceRow } from '../types/catalogView';
import { createCatalogFeed } from '../utils/catalogFeed';
import { catalogQuery, invalidCatalog } from '../utils/catalogContract';
import type { CatalogQuery } from '../utils/catalogContract';

type FeedFilters = Readonly<Omit<CatalogQuery, 'page'>> & Readonly<{ limit: number }>;
function normalize(input: unknown, ids: readonly string[], searchMax = 120, prices = false): FeedFilters {
  // The feed owns pagination. Consumers supply filters and page size only.
  if (input && typeof input === 'object' && Object.prototype.hasOwnProperty.call(input, 'page')) invalidCatalog(400);
  const { page: _page, ...filters } = catalogQuery(input, ids, searchMax, prices);
  return Object.freeze(filters);
}
export const createServiceFeed = (initial: unknown = {}) => createCatalogFeed<PublicService, FeedFilters>({
  initial, normalize: normalizeServiceFilters, load: (query, lifetime) => catalogApi.services(query, lifetime),
});
export const createSearchFeed = (initial: unknown = {}) => createCatalogFeed<CatalogServiceRow, FeedFilters>({
  initial, normalize: normalizeServiceFilters, load: catalogSearchApi.search,
  validateItems: items => {
    try { groupSearchRows(items); }
    catch { throw new ApiError('Thông tin cơ sở đã thay đổi. Hãy tải lại kết quả.', 409); }
  },
});
export const createCategoryFeed = (initial: unknown = {}) => createCatalogFeed<PublicCategory, FeedFilters>({
  initial, normalize: normalizeCategoryFilters, load: (query, lifetime) => catalogApi.categories(query, lifetime),
});
export const createBusinessFeed = (initial: unknown = {}) => createCatalogFeed<PublicBusiness, FeedFilters>({
  initial, normalize: normalizeBusinessFilters, load: (query, lifetime) => catalogApi.businesses(query, lifetime),
});
export const createBranchFeed = (initial: unknown = {}) => createCatalogFeed<PublicBranchSearchRow, FeedFilters>({
  initial, normalize: normalizeBusinessFilters, load: (query, lifetime) => catalogApi.branchSearch(query, lifetime),
});
export const createDistrictFeed = (initial: unknown = {}) => createCatalogFeed<PublicDistrict, FeedFilters>({
  initial, normalize: normalizeDistrictFilters, load: (query, lifetime) => catalogApi.districts(query, lifetime),
});
export const createWardFeed = (initial: unknown = {}) => createCatalogFeed<PublicDistrict, FeedFilters>({
  initial, normalize: normalizeDistrictFilters, load: (query, lifetime) => catalogApi.wards(query, lifetime),
});
export function normalizeServiceFilters(input: unknown): FeedFilters { return normalize(input, ['branchId', 'businessId', 'categoryId', 'districtId', 'wardId'], 160, true); }
export function normalizeCategoryFilters(input: unknown): FeedFilters { return normalize(input, ['businessId']); }
export function normalizeBusinessFilters(input: unknown): FeedFilters { return normalize(input, ['districtId', 'wardId', 'categoryId']); }
export function normalizeDistrictFilters(input: unknown): FeedFilters { return normalize(input, ['provinceId']); }
