import type { PublicBranch, PublicBusiness, PublicCategory, PublicPage, PublicService } from '../types/catalog';
import type { CatalogCategory, CatalogServiceRow, SearchVenue } from '../types/catalogView';
import { invalidCatalog } from '../utils/catalogContract';
import { branchArea } from '../utils/catalogLocation';
import { formatCatalogPrice } from '../utils/catalogPrice';

// Retain the original BerryBloom category icons and venue-initials presentation.
const categoryIcons: readonly Pick<CatalogCategory, 'icon' | 'lib'>[] = [
  { icon: 'leaf-outline', lib: 'ionicons' }, { icon: 'water-outline', lib: 'ionicons' },
  { icon: 'color-fill-outline', lib: 'ionicons' }, { icon: 'hair-dryer', lib: 'mci' },
  { icon: 'sparkles-outline', lib: 'ionicons' }, { icon: 'body-outline', lib: 'ionicons' },
];
const logoText = (name: string) => name.trim().split(/\s+/).slice(0, 3).map(word => Array.from(word)[0]?.toUpperCase()).join('') || 'SPA';
export function mapCategory(category: PublicCategory, index = 0): CatalogCategory {
  const safeIndex = Number.isSafeInteger(index) && index >= 0 ? index : 0;
  return Object.freeze({ id: category.id, label: category.name, ...(category.businessName ? { businessName: category.businessName } : {}), ...categoryIcons[safeIndex % categoryIcons.length] });
}
function byId<T extends { id: string }>(rows: readonly T[]): ReadonlyMap<string, T> {
  const result = new Map(rows.map(row => [row.id, row]));
  if (result.size !== rows.length) invalidCatalog();
  return result;
}
export function mapSearchPage(page: PublicPage<PublicService>, related: Readonly<{
  branches: readonly PublicBranch[]; businesses: readonly PublicBusiness[]; categories?: readonly PublicCategory[];
}>): PublicPage<CatalogServiceRow> {
  const branches = byId(related.branches), businesses = byId(related.businesses), categories = byId(related.categories ?? []);
  const items = page.items.map(service => {
    const branch = branches.get(service.branchId), business = branch ? businesses.get(branch.businessId) : undefined;
    if (!branch || !business) invalidCatalog();
    const category = categories.get(service.categoryId);
    if (category && category.businessId !== business.id) invalidCatalog();
    return Object.freeze({ id: service.id, branchId: branch.id, businessId: business.id, categoryId: service.categoryId,
      displayName: service.name, branchName: branch.name, businessName: business.name, address: branch.address,
      ...branchArea(branch), ...(category ? { categoryName: category.name } : {}),
      price: service.price, priceLabel: formatCatalogPrice(service.price), durationMinutes: service.durationMinutes, updatedAt: service.updatedAt });
  });
  return Object.freeze({ items: Object.freeze(items), total: page.total, page: page.page, limit: page.limit });
}
export function groupSearchRows(rows: readonly CatalogServiceRow[]): readonly SearchVenue[] {
  const groups = new Map<string, { first: CatalogServiceRow; rows: CatalogServiceRow[] }>();
  const serviceIds = new Set<string>();
  for (const row of rows) {
    if (serviceIds.has(row.id)) invalidCatalog();
    serviceIds.add(row.id);
    const group = groups.get(row.branchId);
    if (!group) groups.set(row.branchId, { first: row, rows: [row] });
    else {
      if (group.first.businessId !== row.businessId || group.first.businessName !== row.businessName || group.first.branchName !== row.branchName || group.first.address !== row.address
        || group.first.districtId !== row.districtId || group.first.districtName !== row.districtName || (group.first.wardId ?? null) !== (row.wardId ?? null) || (group.first.wardName ?? null) !== (row.wardName ?? null)) invalidCatalog();
      group.rows.push(row);
    }
  }
  return Object.freeze([...groups.values()].map(({ first, rows: services }) => Object.freeze({ id: first.branchId, businessId: first.businessId,
    name: first.branchName, branchName: first.branchName, address: first.address, districtId: first.districtId,
    districtName: first.districtName, ...(first.wardId ? { wardId: first.wardId, wardName: first.wardName } : {}), logoText: logoText(first.branchName), servicesFromSearch: Object.freeze(services) })));
}
