import type { CatalogArea } from './catalog';
import type { PublicStaff } from './catalog';
import type { CatalogFeedError } from '../utils/catalogFeed';

export type ExpertVenue = CatalogArea & Readonly<{
  id: string; businessId: string; name: string; branchName: string; address: string;
  
}>;
export type ExpertTarget = Readonly<{ venue: ExpertVenue; serviceId: string }>;
export type SearchExpert = PublicStaff & Readonly<{ venue: ExpertVenue }>;
export type ExpertScope = Readonly<{
  branchId: string; serviceId: string; page: number; limit: 20; total: number | null; loaded: number;
}>;
// These totals describe only the first eight current result branches, each
// qualified for its first matching service. They are not a global Staff page.
export type ExpertSnapshot = Readonly<{
  phase: 'IDLE' | 'LOADING' | 'READY' | 'ERROR'; experts: readonly SearchExpert[];
  scopes: readonly ExpertScope[]; hasMore: boolean; isLoadingMore: boolean;
  error: CatalogFeedError | null; moreError: CatalogFeedError | null;
}>;
