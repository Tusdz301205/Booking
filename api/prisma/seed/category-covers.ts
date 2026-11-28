import type { FixtureTable } from './fixture.ts';

// Compatibility for the pre-cover SQL export. Keep all source rows unchanged
// and derive only the new nullable category field from its own public gallery.
export function initializeCategoryCovers(tables: FixtureTable[]) {
  const rows = (name: string) => tables.find(table => table.table === name)!.rows;
  const index = (name: string) => new Map(rows(name).map(row => [row.id, row]));
  const services = index('services'), branches = index('branches'), businesses = index('businesses');
  const media = index('media_files'), districts = index('districts'), wards = index('wards'), provinces = index('provinces');
  const images = [...rows('service_images')].sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)
    || String(a.serviceId).localeCompare(String(b.serviceId), 'en') || String(a.id).localeCompare(String(b.id), 'en'));
  let assigned = 0;
  for (const category of rows('service_categories')) {
    category.coverMediaId = null;
    if (category.deletedAt !== null) continue;
    for (const image of images) {
      const service = services.get(image.serviceId), file = media.get(image.mediaId);
      if (!service || service.categoryId !== category.id || service.deletedAt !== null || service.status !== 'ACTIVE' || !service.isBookable
        || image.deletedAt !== null || image.imageType !== 'PROMOTIONAL' || image.visibility !== 'PUBLIC'
        || !file || file.deletedAt !== null || file.purpose !== 'PROMOTIONAL' || file.visibility !== 'PUBLIC'
        || file.businessId !== category.businessId || !['image/png', 'image/jpeg', 'image/webp'].includes(String(file.mimeType))) continue;
      const branch = branches.get(service.branchId), business = businesses.get(category.businessId);
      if (!branch || branch.businessId !== category.businessId || branch.deletedAt !== null || branch.status !== 'APPROVED'
        || !business || business.deletedAt !== null || business.status !== 'APPROVED'
        || file.branchId !== null && file.branchId !== branch.id) continue;
      const district = districts.get(branch.districtId), ward = wards.get(branch.wardId);
      if (provinces.get(district?.provinceId)?.code !== 'HCM' && provinces.get(ward?.provinceId)?.code !== 'HCM') continue;
      category.coverMediaId = file.id;
      assigned++;
      break;
    }
  }
  return assigned;
}
