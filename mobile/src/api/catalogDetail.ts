import { catalogApi } from './catalog';
import { combosApi } from './combos';
import type { PublicComboDetail, PublicServiceDetail, PublicStaffDetail, PublicVenueDetail } from '../types/catalogDetail';
import { invalidCatalog } from '../utils/catalogContract';

type ReadOptions = Readonly<{ signal?: AbortSignal }>;
const capture = (options: ReadOptions): ReadOptions => Object.freeze({ signal: options.signal });
function current(options: ReadOptions): void {
  if (options.signal?.aborted) { const error = new Error('Đã dừng tải chi tiết.'); error.name = 'AbortError'; throw error; }
}
async function read<T>(options: ReadOptions, load: () => Promise<T>): Promise<T> {
  current(options); const result = await load(); current(options); return result;
}
async function venue(branchId: string, options: ReadOptions) {
  const branch = await read(options, () => catalogApi.branch(branchId, options));
  if (branch.timezone !== 'Asia/Ho_Chi_Minh') invalidCatalog();
  const business = await read(options, () => catalogApi.business(branch.businessId, options));
  return Object.freeze({ branch, business });
}

export const catalogDetailApi = Object.freeze({
  combo: async (id: string, options: ReadOptions = {}): Promise<PublicComboDetail> => {
    const scope = capture(options), combo = await read(scope, () => combosApi.detail(id, scope));
    const detail = await venue(combo.branchId, scope); current(scope);
    return Object.freeze({ kind: 'combo', combo, ...detail });
  },
  branch: async (id: string, options: ReadOptions = {}): Promise<PublicVenueDetail> => {
    const scope = capture(options), detail = await venue(id, scope); current(scope);
    return Object.freeze({ kind: 'branch', ...detail });
  },
  service: async (id: string, options: ReadOptions = {}): Promise<PublicServiceDetail> => {
    const scope = capture(options), service = await read(scope, () => catalogApi.service(id, scope));
    const detail = await venue(service.branchId, scope); current(scope);
    return Object.freeze({ kind: 'service', service, ...detail });
  },
  staff: async (id: string, options: ReadOptions = {}): Promise<PublicStaffDetail> => {
    const scope = capture(options), staff = await read(scope, () => catalogApi.staffMember(id, scope));
    const detail = await venue(staff.branchId, scope); current(scope);
    return Object.freeze({ kind: 'staff', staff, ...detail });
  },
});
