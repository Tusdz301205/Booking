import { publicRequest, withQuery } from './client';
import type { PageQuery } from '../types/catalog';
import { catalogId, catalogPage, catalogQuery, invalidCatalog } from '../utils/catalogContract';
import { publicServiceVariant } from '../utils/serviceVariantContract';

export const serviceVariantsApi = Object.freeze({
  list: async (serviceId: string, input: PageQuery = {}, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const key = catalogId(serviceId, 400), query = catalogQuery(input, [], 120, false, false);
    const page = catalogPage(await publicRequest<unknown>(withQuery(`/services/${key}/variants`, query), { signal: options.signal }),
      query, value => publicServiceVariant(value, key));
    if (new Set(page.items.map(item => item.code)).size !== page.items.length) invalidCatalog();
    return page;
  },
});
