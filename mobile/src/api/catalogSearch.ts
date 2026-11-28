import { catalogApi } from './catalog';
import type { ServiceQuery } from '../types/catalog';
import { mapSearchPage } from '../mappers/catalog';
import { catalogQuery } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';

export type PublicQueryLifetime = Readonly<{ isCurrent: () => boolean; signal?: AbortSignal }>;
export const catalogSearchApi = Object.freeze({
  search: async (input: ServiceQuery = {}, lifetime?: PublicQueryLifetime) => {
    const query = catalogQuery(input, ['branchId', 'businessId', 'categoryId', 'districtId', 'wardId'], 160, true);
    const assertCurrent = () => { if (lifetime && !lifetime.isCurrent()) throw new ApiError('Bộ lọc đã thay đổi. Hãy tải lại kết quả.', 409); };
    assertCurrent();
    const page = await catalogApi.services(query, lifetime);
    assertCurrent();
    // At most one lookup per identity in this requested Service page. Never
    // walk all Services, Branches, Businesses or Category pages to build a card.
    let failed = false;
    async function bounded<T, R>(items: readonly T[], load: (item: T) => Promise<R>): Promise<R[]> {
      const result: R[] = new Array(items.length);
      let next = 0;
      async function worker() {
        while (!failed) {
          assertCurrent();
          const index = next++;
          if (index >= items.length) return;
          try { result[index] = await load(items[index]); assertCurrent(); }
          catch (reason) { failed = true; throw reason; }
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
      return result;
    }
    const branches = await bounded([...new Set(page.items.map(service => service.branchId))], async id => {
      const branch = await catalogApi.branch(id, lifetime);
      if ((query.businessId !== undefined && branch.businessId !== query.businessId) || (query.districtId !== undefined && branch.district?.id !== query.districtId) || (query.wardId !== undefined && branch.ward?.id !== query.wardId))
        throw new ApiError('Địa điểm đã thay đổi. Hãy tải lại kết quả.', 409);
      return branch;
    });
    const businessIds = [...new Set(branches.map(branch => branch.businessId))];
    const businesses = await bounded(businessIds, id => catalogApi.business(id, lifetime));
    const categories = (await bounded(businessIds, async businessId => {
      const result = await catalogApi.categories({ businessId, page: 1, limit: 100 }, lifetime);
      return result.items.filter(category => page.items.some(service => service.categoryId === category.id));
    })).flat();
    assertCurrent();
    return mapSearchPage(page, { branches, businesses, categories });
  },
});
