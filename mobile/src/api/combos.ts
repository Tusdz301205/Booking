import { publicRequest, withQuery } from './client';
import type { ComboQuery } from '../types/combos';
import { publicCombo } from '../utils/comboContract';
import { catalogId, catalogPage, catalogQuery, sameId } from '../utils/catalogContract';

type ReadOptions = Readonly<{ signal?: AbortSignal }>;
export const combosApi = Object.freeze({
  list: async (input: ComboQuery = {}, options: ReadOptions = {}) => {
    const query = catalogQuery(input, ['branchId'], 160);
    return catalogPage(await publicRequest<unknown>(withQuery('/combos', query), { signal: options.signal }), query, value => {
      const combo = publicCombo(value); sameId(combo.branchId, query.branchId); return combo;
    });
  },
  detail: async (id: string, options: ReadOptions = {}) => {
    const key = catalogId(id, 400), combo = publicCombo(await publicRequest<unknown>(`/combos/${key}`, { signal: options.signal }));
    sameId(combo.id, key); return combo;
  },
});
