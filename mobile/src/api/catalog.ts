import { publicRequest, withQuery } from './client';
import type { BusinessQuery, CategoryQuery, DistrictQuery, PageQuery, PublicBranch, PublicBusiness, PublicCategory, PublicDistrict, PublicLocation, PublicService, PublicStaff, SearchQuery, ServiceQuery, StaffQuery } from '../types/catalog';
import { catalogId, catalogPage, catalogQuery, integer, invalidCatalog, money, moneyCents, record, requiredText, sameId, text } from '../utils/catalogContract';
import type { CatalogQuery } from '../utils/catalogContract';

const location = (value: unknown): PublicLocation => {
  const row = record(value);
  return Object.freeze({ id: catalogId(row.id), name: requiredText(row.name), code: requiredText(row.code) });
};
const district = (value: unknown): PublicDistrict => {
  const row = record(value);
  return Object.freeze({ ...location(row), provinceId: catalogId(row.provinceId) });
};
const business = (value: unknown): PublicBusiness => {
  const row = record(value);
  return Object.freeze({ id: catalogId(row.id), name: requiredText(row.name, 120), slug: requiredText(row.slug, 80),
    description: text(row.description, 5000, true), contactEmail: text(row.contactEmail, 254, true), contactPhone: text(row.contactPhone, 20, true) });
};
const branch = (value: unknown): PublicBranch => {
  const row = record(value);
  const currentDistrict = row.district === null ? null : location(row.district), ward = row.ward == null ? null : location(row.ward);
  if (!currentDistrict && !ward) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), businessId: catalogId(row.businessId), name: requiredText(row.name),
    address: requiredText(row.address), timezone: requiredText(row.timezone), district: currentDistrict, ...(row.ward === undefined ? {} : { ward }) });
};
const category = (value: unknown): PublicCategory => {
  const row = record(value);
  return Object.freeze({ id: catalogId(row.id), businessId: catalogId(row.businessId), name: requiredText(row.name), slug: requiredText(row.slug),
    ...(row.businessName === undefined ? {} : { businessName: requiredText(row.businessName, 120) }) });
};
const service = (value: unknown): PublicService => {
  const row = record(value);
  if (row.status !== 'ACTIVE' || row.isBookable !== true || typeof row.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.updatedAt)
    || !Number.isFinite(Date.parse(row.updatedAt)) || new Date(row.updatedAt).toISOString() !== row.updatedAt) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), branchId: catalogId(row.branchId), categoryId: catalogId(row.categoryId), name: requiredText(row.name, 160),
    description: text(row.description, 4000, true), price: money(row.price), durationMinutes: integer(row.durationMinutes, 1, 2147483647),
    status: 'ACTIVE', isBookable: true, updatedAt: row.updatedAt });
};
const staff = (value: unknown): PublicStaff => {
  const row = record(value);
  if (row.isBookable !== true) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), branchId: catalogId(row.branchId), name: requiredText(row.name), bio: text(row.bio, 5000, true), isBookable: true });
};

async function page<T extends { id: string }>(path: string, query: CatalogQuery, project: (value: unknown) => T, signal?: AbortSignal) {
  return catalogPage(await publicRequest<unknown>(withQuery(path, query), { signal }), query, project);
}
async function detail<T extends { id: string }>(path: string, id: string, project: (value: unknown) => T, signal?: AbortSignal) {
  const item = project(await publicRequest<unknown>(path, { signal }));
  sameId(item.id, id);
  return item;
}
export const catalogApi = Object.freeze({
  branchSearch: async (input: BusinessQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const query = catalogQuery(input, ['districtId', 'wardId', 'categoryId']);
    return page('/branches', query, value => {
      const row = record(value), item = branch(row), parent = business(row.business);
      sameId(item.businessId, parent.id);
      if (query.districtId !== undefined && item.district?.id !== query.districtId || query.wardId !== undefined && item.ward?.id !== query.wardId) invalidCatalog();
      return Object.freeze({ ...item, business: parent });
    }, options.signal);
  },
  businesses: async (input: BusinessQuery = {}, options: { signal?: AbortSignal } = {}) => page('/business', catalogQuery(input, ['districtId', 'wardId', 'categoryId']), business, options.signal),
  business: async (id: string, options: { signal?: AbortSignal } = {}) => { const key = catalogId(id, 400); return detail(`/business/${key}/detail`, key, business, options.signal); },
  branches: async (businessId: string, input: PageQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const key = catalogId(businessId, 400), query = catalogQuery(input, [], 120, false, false);
    return page(`/branches/business/${key}`, query, value => { const item = branch(value); sameId(item.businessId, key); return item; }, options.signal);
  },
  branch: async (id: string, options: { signal?: AbortSignal } = {}) => { const key = catalogId(id, 400); return detail(`/branches/${key}`, key, branch, options.signal); },
  categories: async (input: CategoryQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const query = catalogQuery(input, ['businessId']);
    return page('/services/categories', query, value => { const item = category(value); sameId(item.businessId, query.businessId); return item; }, options.signal);
  },
  provinces: async (input: SearchQuery = {}, options: { signal?: AbortSignal } = {}) => page('/locations/provinces', catalogQuery(input), value => {
    const item = location(value); if (item.code !== 'HCM') invalidCatalog(); return item;
  }, options.signal),
  districts: async (input: DistrictQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const query = catalogQuery(input, ['provinceId']);
    return page('/locations/districts', query, value => { const item = district(value); sameId(item.provinceId, query.provinceId); return item; }, options.signal);
  },
  wards: async (input: DistrictQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const query = catalogQuery(input, ['provinceId']);
    return page('/locations/wards', query, value => { const item = district(value); sameId(item.provinceId, query.provinceId); return item; }, options.signal);
  },
  services: async (input: ServiceQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const query = catalogQuery(input, ['branchId', 'businessId', 'categoryId', 'districtId', 'wardId'], 160, true);
    return page('/services', query, value => {
      const item = service(value); sameId(item.branchId, query.branchId); sameId(item.categoryId, query.categoryId);
      if ((query.minPrice !== undefined && moneyCents(item.price) < moneyCents(String(query.minPrice)))
        || (query.maxPrice !== undefined && moneyCents(item.price) > moneyCents(String(query.maxPrice)))) invalidCatalog();
      return item;
    }, options.signal);
  },
  service: async (id: string, options: { signal?: AbortSignal } = {}) => { const key = catalogId(id, 400); return detail(`/services/${key}`, key, service, options.signal); },
  staff: async (input: StaffQuery = {}, options: { signal?: AbortSignal } = {}) => {
    const query = catalogQuery(input, ['branchId', 'serviceId'], 160);
    return page('/staff', query, value => { const item = staff(value); sameId(item.branchId, query.branchId); return item; }, options.signal);
  },
  staffMember: async (id: string, options: { signal?: AbortSignal } = {}) => { const key = catalogId(id, 400); return detail(`/staff/${key}`, key, staff, options.signal); },
});
