import { catalogApi } from '../api/catalog';
import { mediaApi } from '../api/media';
import { serviceVariantsApi } from '../api/serviceVariants';
import { staffServicesApi } from '../api/staffServices';
import { combosApi } from '../api/combos';
import { mapComboPage } from '../mappers/combos';
import type { PublicCategory, PublicPage, PublicService, PublicStaff } from '../types/catalog';
import type { ComboCardView } from '../types/comboView';
import type { PublicCatalogDetail } from '../types/catalogDetail';
import type { PublicGalleryImage, PublicResultPhoto } from '../types/media';
import type { PublicServiceVariant } from '../types/serviceVariants';
import type { PublicQualifiedService } from '../types/staffServices';
import { createCatalogFeed } from '../utils/catalogFeed';
import type { CatalogFeedSnapshot } from '../utils/catalogFeed';
import { invalidCatalog } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';
import { createPublicResource, createPublicResourceCooldown } from './publicResource';

export type DetailPageItems = {
  variants: PublicServiceVariant;
  staff: PublicStaff;
  services: PublicService | PublicQualifiedService;
  gallery: PublicGalleryImage;
  results: PublicResultPhoto;
  categories: PublicCategory;
  combos: ComboCardView;
};
export type DetailPageSlot = keyof DetailPageItems;
export type DetailPageSnapshot<T> = Omit<CatalogFeedSnapshot<T>, 'phase'> & Readonly<{
  phase: CatalogFeedSnapshot<T>['phase'] | 'SUSPENDED';
}>;

type Query = Readonly<{ page: number; limit: 20 }>;
type Readers = { [S in DetailPageSlot]: (primary: PublicCatalogDetail, query: Query, options: Readonly<{ signal: AbortSignal }>) => Promise<PublicPage<DetailPageItems[S]>> };
const readers: Readers = {
  variants: (primary, query, options) => {
    if (primary.kind !== 'service') invalidCatalog(400);
    return serviceVariantsApi.list(primary.service.id, query, options);
  },
  staff: (primary, query, options) => {
    if (primary.kind !== 'branch' && primary.kind !== 'service') invalidCatalog(400);
    return catalogApi.staff({ ...query, branchId: primary.branch.id, ...(primary.kind === 'service' ? { serviceId: primary.service.id } : {}) }, options);
  },
  services: (primary, query, options) => {
    if (primary.kind !== 'branch' && primary.kind !== 'staff') invalidCatalog(400);
    return primary.kind === 'staff' ? staffServicesApi.list(primary.staff.id, query, options) : catalogApi.services({ ...query, branchId: primary.branch.id }, options);
  },
  gallery: (primary, query, options) => mediaApi.gallery(primary.kind, primary.kind === 'service' ? primary.service.id : primary.kind === 'staff' ? primary.staff.id : primary.kind === 'combo' ? primary.combo.id : primary.branch.id, query, options),
  results: (primary, query, options) => { if (primary.kind !== 'service') invalidCatalog(400); return mediaApi.resultPhotos(primary.service.id, query, options); },
  categories: (primary, query, options) => {
    if (primary.kind !== 'branch') invalidCatalog(400);
    return catalogApi.categories({ ...query, businessId: primary.business.id }, options);
  },
  combos: async (primary, query, options) => {
    if (primary.kind !== 'branch' && primary.kind !== 'combo') invalidCatalog(400);
    return mapComboPage(await combosApi.list({ ...query, branchId: primary.branch.id }, options), [primary.branch]);
  },
};

export function detailPageApplicable(slot: DetailPageSlot, primary: PublicCatalogDetail): boolean {
  return slot === 'variants' || slot === 'results' ? primary.kind === 'service' : slot === 'staff' ? primary.kind === 'branch' || primary.kind === 'service'
    : slot === 'services' ? primary.kind === 'branch' || primary.kind === 'staff' : slot === 'categories' ? primary.kind === 'branch'
    : slot === 'combos' ? primary.kind === 'branch' || primary.kind === 'combo' : true;
}
const changed = (): never => { throw new ApiError('Thông tin dịch vụ hoặc chuyên viên đã thay đổi. Hãy tải lại chi tiết.', 409); };

export function createDetailPages<S extends DetailPageSlot>(slot: S, primary: PublicCatalogDetail, cooldown = createPublicResourceCooldown(), current: () => boolean = () => true) {
  if (!Object.prototype.hasOwnProperty.call(readers, slot) || !detailPageApplicable(slot, primary)) invalidCatalog(400);
  type Item = DetailPageItems[S];
  const resources = new Set<ReturnType<typeof createPublicResource<PublicPage<Item>>>>();
  const validate: { [K in DetailPageSlot]: (items: readonly DetailPageItems[K][]) => void } = {
    variants: items => { if (new Set(items.map(item => item.code)).size !== items.length) changed(); },
    staff: items => { if (items.some(item => item.branchId !== primary.branch.id)) changed(); },
    services: items => { if (items.some(item => item.branchId !== primary.branch.id)) changed(); },
    gallery: () => {},
    results: items => { if (primary.kind !== 'service' || items.some(item => item.serviceId !== primary.service.id)
      || new Set(items.map(item => item.mediaId)).size !== items.length || items.some((item, index) => index > 0 && (item.sortOrder < items[index - 1].sortOrder
        || item.sortOrder === items[index - 1].sortOrder && item.id <= items[index - 1].id))) changed(); },
    categories: items => { if (items.some(item => item.businessId !== primary.business.id)) changed(); },
    combos: items => { if (items.some(item => item.branchId !== primary.branch.id)) changed(); },
  };
  const feed = createCatalogFeed<Item, Readonly<{ limit: 20 }>>({
    loadOwnsDeadline: true,
    initial: undefined, normalize: () => Object.freeze({ limit: 20 }), validateItems: validate[slot],
    load: async (query, lifetime) => {
      if (!lifetime.isCurrent() || !current()) throw new Error('Detail page inactive');
      // A first-page refresh supersedes a pending next page in the feed. Abort
      // that owned read too, rather than retaining its timer until timeout.
      for (const previous of resources) previous.stop();
      resources.clear();
      const resource = createPublicResource<PublicPage<Item>>(async options => {
        const active = () => lifetime.isCurrent() && current() && !options.signal.aborted;
        if (!active()) throw new ApiError('Lượt xem ảnh hoặc danh mục đã thay đổi.', 0);
        try { const result = await readers[slot](primary, query, options); if (!active()) throw new ApiError('Lượt xem ảnh hoặc danh mục đã thay đổi.', 0); return result; }
        catch (error) { if (!active()) throw new ApiError('Lượt xem ảnh hoặc danh mục đã thay đổi.', 0); throw error; }
      }, cooldown);
      resources.add(resource);
      try {
        resource.start(); await resource.reload();
        if (!lifetime.isCurrent() || !current()) throw new Error('Detail page inactive');
        const result = resource.getSnapshot();
        if (result.phase !== 'READY' || !result.data) {
          const error = result.error;
          throw new ApiError(error?.message ?? 'Chưa tải được danh sách. Vui lòng thử lại.', error?.status ?? 0, undefined,
            error?.retryAt == null ? undefined : Math.max(0, error.retryAt - Date.now()));
        }
        return result.data;
      } finally { resources.delete(resource); resource.stop(); }
    },
  });
  return Object.freeze({ ...feed, dispose: () => { feed.dispose(); for (const resource of resources) resource.stop(); resources.clear(); } });
}
