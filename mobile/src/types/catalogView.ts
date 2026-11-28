import type { CatalogArea } from './catalog';
export type CatalogCategory = Readonly<{ id: string; label: string; businessName?: string; icon: string; lib: 'ionicons' | 'mci' }>;
export type CatalogServiceRow = CatalogArea & Readonly<{
  id: string; branchId: string; businessId: string; categoryId: string;
  displayName: string; branchName: string; businessName: string; address: string;
   categoryName?: string;
  price: string; priceLabel: string; durationMinutes: number; updatedAt: string;
}>;
export type SearchVenue = CatalogArea & Readonly<{
  id: string; businessId: string; name: string; branchName: string; address: string;
   logoText: string;
  servicesFromSearch: readonly CatalogServiceRow[];
}>;
