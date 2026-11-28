import type { CatalogFeedError } from '../utils/catalogFeed';

export type PublicResourceLoader<T> = (options: Readonly<{ signal: AbortSignal }>) => Promise<T>;
export type PublicResourceSnapshot<T> = Readonly<{
  phase: 'IDLE' | 'LOADING' | 'READY' | 'ERROR' | 'SUSPENDED';
  data: T | undefined;
  error: CatalogFeedError | null;
}>;
