import type { PublicDistrict } from '../types/catalog';
import { catalogId, invalidCatalog, record, requiredText } from './catalogContract';

export const ALL_AREAS = 'Tất cả khu vực';
export const ALL_AREAS_VALUE = '__all_areas__';
export function districtSelection(value: unknown): PublicDistrict | null {
  if (value === null) return null;
  try {
    const row = record(value);
    return Object.freeze({ id: catalogId(row.id, 400), provinceId: catalogId(row.provinceId, 400),
      name: requiredText(row.name), code: requiredText(row.code) });
  } catch { return invalidCatalog(400); }
}
