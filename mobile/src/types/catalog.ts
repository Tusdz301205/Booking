export type PublicPage<T> = Readonly<{ items: readonly T[]; total: number; page: number; limit: number }>;
export type PageQuery = Readonly<{ page?: number; limit?: number }>;
export type SearchQuery = PageQuery & Readonly<{ search?: string }>;
export type BusinessQuery = SearchQuery & Readonly<{ districtId?: string; wardId?: string; categoryId?: string }>;
export type CategoryQuery = SearchQuery & Readonly<{ businessId?: string }>;
export type DistrictQuery = SearchQuery & Readonly<{ provinceId?: string }>;
export type ServiceSort = 'name' | 'price-asc' | 'price-desc';
export type ServiceQuery = SearchQuery & Readonly<{
  branchId?: string; businessId?: string; categoryId?: string; districtId?: string; wardId?: string;
  minPrice?: string; maxPrice?: string; sort?: ServiceSort;
}>;
export type StaffQuery = SearchQuery & Readonly<{ branchId?: string; serviceId?: string }>;

export type PublicBusiness = Readonly<{
  id: string; name: string; slug: string; description: string | null;
  contactEmail: string | null; contactPhone: string | null;
}>;
export type PublicLocation = Readonly<{ id: string; code: string; name: string }>;
export type PublicDistrict = PublicLocation & Readonly<{ provinceId: string }>;
export type PublicWard = PublicDistrict;
export type CatalogArea = Readonly<{ districtId: string | null; districtName: string | null; wardId?: string | null; wardName?: string | null }>;
export type PublicBranch = Readonly<{
  id: string; businessId: string; name: string; address: string; timezone: string; district: PublicLocation | null; ward?: PublicLocation | null;
}>;
export type PublicCategory = Readonly<{ id: string; businessId: string; name: string; slug: string; businessName?: string }>;
export type PublicBranchSearchRow = PublicBranch & Readonly<{ business: PublicBusiness }>;
export type PublicService = Readonly<{
  id: string; branchId: string; categoryId: string; name: string; description: string | null;
  price: string; durationMinutes: number; status: 'ACTIVE'; isBookable: true; updatedAt: string;
}>;
export type PublicStaff = Readonly<{ id: string; branchId: string; name: string; bio: string | null; isBookable: true }>;
