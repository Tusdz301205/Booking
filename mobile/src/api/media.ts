import { publicRequest, withQuery } from './client';
import type { PageQuery } from '../types/catalog';
import type { GalleryKind } from '../types/media';
import { catalogId, catalogPage, catalogQuery, invalidCatalog } from '../utils/catalogContract';
import { galleryKind, publicGalleryImage, publicResultPhoto } from '../utils/publicMedia';
import { ApiError } from '../utils/requestError';

type ReadOptions = Readonly<{ signal?: AbortSignal }>;
export const mediaApi = Object.freeze({
  gallery: async (kind: GalleryKind, targetId: string, input: PageQuery = {}, options: ReadOptions = {}) => {
    const key = catalogId(targetId, 400), target = galleryKind(kind), query = catalogQuery(input, [], 120, false, false);
    return catalogPage(await publicRequest<unknown>(withQuery(`/media/gallery/public/${target}/${key}`, query), { signal: options.signal }), query, publicGalleryImage);
  },
  resultPhotos: async (serviceId: string, input: PageQuery = {}, options: ReadOptions = {}) => {
    const key = catalogId(serviceId, 400), query = catalogQuery(input, [], 120, false, false), signal = options.signal;
    const current = () => { if (signal?.aborted) throw new ApiError('Đã dừng tải ảnh kết quả.', 0); };
    current(); let response: unknown;
    try { response = await publicRequest<unknown>(withQuery(`/media/result-photos/public/${key}`, query), { method: 'GET', signal }); }
    catch (error) { current(); throw error; }
    current(); const page = catalogPage(response, query, value => publicResultPhoto(value, key));
    if (page.items.length !== Math.min(page.limit, Math.max(0, page.total - (page.page - 1) * page.limit))
      || new Set(page.items.map(item => item.mediaId)).size !== page.items.length
      || page.items.some((item, index) => index > 0 && (item.sortOrder < page.items[index - 1].sortOrder
        || item.sortOrder === page.items[index - 1].sortOrder && item.id <= page.items[index - 1].id))) invalidCatalog();
    return page;
  },
});
