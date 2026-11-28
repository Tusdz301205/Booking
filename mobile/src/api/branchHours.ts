import { publicRequest } from './client';
import { catalogId } from '../utils/catalogContract';
import { publicBranchHours } from '../utils/branchHoursContract';

export const branchHoursApi = Object.freeze({
  get: async (branchId: string, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const key = catalogId(branchId, 400);
    return publicBranchHours(await publicRequest<unknown>(`/branches/${key}/working-hours`, { signal: options.signal }));
  },
});
