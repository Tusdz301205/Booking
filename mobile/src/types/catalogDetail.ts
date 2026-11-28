import type { PublicBranch, PublicBusiness, PublicService, PublicStaff } from './catalog';
import type { PublicCombo } from './combos';

export type CatalogDetailKind = 'branch' | 'service' | 'staff' | 'combo';
type Venue = Readonly<{ branch: PublicBranch; business: PublicBusiness }>;
export type PublicVenueDetail = Venue & Readonly<{ kind: 'branch' }>;
export type PublicServiceDetail = Venue & Readonly<{ kind: 'service'; service: PublicService }>;
export type PublicStaffDetail = Venue & Readonly<{ kind: 'staff'; staff: PublicStaff }>;
export type PublicComboDetail = Venue & Readonly<{ kind: 'combo'; combo: PublicCombo }>;
export type PublicCatalogDetail = PublicVenueDetail | PublicServiceDetail | PublicStaffDetail | PublicComboDetail;
