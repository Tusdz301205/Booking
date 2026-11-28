import { combosApi } from './combos';
import { catalogApi } from './catalog';
import type { ComboQuery } from '../types/combos';
import type { PublicBranch } from '../types/catalog';
import type { PublicQueryLifetime } from './catalogSearch';
import { mapComboPage } from '../mappers/combos';
import { ApiError } from '../utils/requestError';

export const comboCatalogApi = Object.freeze({
  page: async (input: ComboQuery = {}, lifetime?: PublicQueryLifetime) => {
    const assertCurrent = () => { if (lifetime && !lifetime.isCurrent()) throw new ApiError('Kết quả đã thay đổi. Hãy tải lại combo.', 409); };
    assertCurrent();
    const page = await combosApi.list(input, lifetime);
    assertCurrent();
    const ids = [...new Set(page.items.map(combo => combo.branchId))], branches: PublicBranch[] = new Array(ids.length);
    let cursor = 0, failed = false;
    async function worker() {
      while (!failed) {
        assertCurrent();
        const index = cursor++; if (index >= ids.length) return;
        try { branches[index] = await catalogApi.branch(ids[index], lifetime); assertCurrent(); }
        catch (reason) { failed = true; throw reason; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
    assertCurrent();
    return mapComboPage(page, branches);
  },
});
