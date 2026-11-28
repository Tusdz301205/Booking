import { useMemo } from 'react';
import { catalogDetailApi } from '../api/catalogDetail';
import type { CatalogDetailKind, PublicCatalogDetail } from '../types/catalogDetail';
import type { PublicResourceLoader } from '../types/publicResource';
import { invalidCatalog } from '../utils/catalogContract';
import { useDiscoveryResource } from './useDiscoveryResource';

export function useCatalogDetail(kind: CatalogDetailKind, id: string, enabled = true) {
  const fetcher = useMemo<PublicResourceLoader<PublicCatalogDetail>>(() => options => {
    if (kind !== 'branch' && kind !== 'service' && kind !== 'staff' && kind !== 'combo') invalidCatalog(400);
    return catalogDetailApi[kind](id, options);
  }, [kind, id]);
  return useDiscoveryResource(fetcher, enabled);
}
