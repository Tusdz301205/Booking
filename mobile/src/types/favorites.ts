import type { SessionLease } from '../api/client';

export type FavoriteError = Readonly<{ message: string; status: number; retryAt: number | null }>;
export type FavoriteState = Readonly<{
  phase: 'LOADING' | 'READY' | 'UNAVAILABLE' | 'MUTATING' | 'UNCERTAIN' | 'ERROR';
  saved: boolean | null | undefined; isRefreshing: boolean; error: FavoriteError | null;
}>;
export type FavoritesSnapshot = Readonly<{
  phase: 'IDLE' | 'GUEST' | 'ACTIVE'; lease: SessionLease; epoch: number;
  entries: Readonly<Record<string, FavoriteState>>;
}>;
export type FavoriteMutationResult = Readonly<{ serviceId: string; saved: boolean | null; outcome: 'ACKNOWLEDGED' | 'RECONCILED' }>;
