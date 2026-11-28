import { publicRequest, withQuery } from './client';
import type { PageQuery } from '../types/catalog';
import { catalogId, catalogPage, catalogQuery } from '../utils/catalogContract';
import { publicQualifiedService } from '../utils/staffServiceContract';

export const staffServicesApi = Object.freeze({
  list: async (staffId: string, input: PageQuery = {}, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const key = catalogId(staffId, 400), query = catalogQuery(input, [], 120, false, false);
    return catalogPage(await publicRequest<unknown>(withQuery(`/staff/${key}/services`, query), { signal: options.signal }),
      query, value => publicQualifiedService(value, key));
  },
});
