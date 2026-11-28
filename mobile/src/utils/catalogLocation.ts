import type { CatalogArea, PublicBranch } from '../types/catalog';
import { catalogId, invalidCatalog, requiredText } from './catalogContract';

export function viewArea(value: { districtId: unknown; districtName: unknown; wardId?: unknown; wardName?: unknown }): CatalogArea {
  const districtId = value.districtId === null ? null : catalogId(value.districtId), wardId = value.wardId == null ? null : catalogId(value.wardId);
  if (!districtId && !wardId) invalidCatalog();
  return Object.freeze({ districtId, districtName: districtId ? requiredText(value.districtName) : null,
    ...(wardId ? { wardId, wardName: requiredText(value.wardName) } : {}) });
}
export function branchArea(branch: PublicBranch): CatalogArea {
  return viewArea({ districtId: branch.district?.id ?? null, districtName: branch.district?.name ?? null, wardId: branch.ward?.id, wardName: branch.ward?.name });
}
export const areaLabel = (value: { wardName?: string | null; districtName?: string | null }) => value.wardName || value.districtName || 'Chưa cập nhật khu vực';
