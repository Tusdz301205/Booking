import { useMemo } from 'react';
import { branchHoursApi } from '../api/branchHours';
import type { PublicVenueDetail } from '../types/catalogDetail';
import type { PublicResourceLoader } from '../types/publicResource';
import type { PublicBranchHours } from '../types/branchHours';
import { invalidCatalog } from '../utils/catalogContract';
import { useDiscoveryResource } from './useDiscoveryResource';
import { useDetailPages } from './useDetailPages';

// Each optional rail owns its errors, retry and lifetime. A fresh primary proof
// revalidates even unchanged IDs; weekly hours do not prove dated availability.
export default function useVenueExtras(primary: PublicVenueDetail | undefined, enabled = true) {
  const allowed = Boolean(enabled && primary?.kind === 'branch');
  const loader = useMemo<PublicResourceLoader<PublicBranchHours>>(() => options => {
    if (!primary || primary.kind !== 'branch') invalidCatalog(400);
    return branchHoursApi.get(primary.branch.id, options);
  }, [primary]);
  const hours = useDiscoveryResource(loader, allowed);
  const categories = useDetailPages('categories', primary, allowed);
  const combos = useDetailPages('combos', primary, allowed);
  return useMemo(() => Object.freeze({ hours, categories, combos }), [hours, categories, combos]);
}
