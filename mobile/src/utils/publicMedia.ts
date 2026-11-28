import { API_BASE_URL } from '../config/api';
import type { GalleryKind, PublicGalleryImage, PublicResultPhoto } from '../types/media';
import { catalogId, integer, invalidCatalog, record, sameId } from './catalogContract';
import { ApiError } from './requestError';

export function galleryKind(value: unknown): GalleryKind {
  if (typeof value !== 'string' || !['business', 'branch', 'service', 'combo', 'staff'].includes(value))
    throw new ApiError('Loại thư viện ảnh không hợp lệ.', 400);
  return value as GalleryKind;
}
function contentPath(mediaId: string, path: unknown): string {
  const expected = `/api/v1/media/public/${mediaId}`;
  if (path !== expected) invalidCatalog();
  return expected;
}
// Native Image needs an absolute URL. The server's public path is a proof of
// route/identity, never an arbitrary redirect or a private signed attachment.
export function publicMediaUri(mediaId: string, path: unknown): string {
  const key = catalogId(mediaId); contentPath(key, path);
  try {
    const base = new URL(API_BASE_URL), configured = API_BASE_URL.replace(/\/$/, '');
    if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error();
    const uri = new URL(`${configured}/media/public/${key}`);
    if (uri.origin !== base.origin || uri.pathname !== base.pathname.replace(/\/$/, '') + `/media/public/${key}`) throw new Error();
    return uri.href;
  } catch { throw new ApiError('Địa chỉ ảnh công khai chưa hợp lệ.', 400); }
}
export function publicThumbnailUri(mediaId: string, path: unknown, width: 320 | 640 | 960 = 640): string {
  if (![320, 640, 960].includes(width)) throw new ApiError('Kích thước ảnh chưa hợp lệ.', 400);
  return publicMediaUri(mediaId, path) + '/thumbnail?width=' + width;
}
export function publicGalleryImage(value: unknown): PublicGalleryImage {
  const row = record(value), mediaId = catalogId(row.mediaId);
  if (row.imageType !== 'PROMOTIONAL' || row.active !== true || !['image/png', 'image/jpeg', 'image/webp'].includes(row.mimeType as string)) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), mediaId, sortOrder: integer(row.sortOrder, 0, 100000), active: true, imageType: 'PROMOTIONAL',
    mimeType: row.mimeType as PublicGalleryImage['mimeType'], sizeBytes: integer(row.sizeBytes, 1, 2147483647), contentUrl: contentPath(mediaId, row.contentUrl) });
}
export function publicResultPhoto(value: unknown, serviceId: string): PublicResultPhoto {
  const row = record(value), mediaId = catalogId(row.mediaId), actualServiceId = catalogId(row.serviceId);
  sameId(actualServiceId, serviceId);
  if (row.imageType !== 'RESULT' || typeof row.publishedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.publishedAt)
    || !Number.isFinite(Date.parse(row.publishedAt)) || new Date(row.publishedAt).toISOString() !== row.publishedAt) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), serviceId: actualServiceId, mediaId, sortOrder: integer(row.sortOrder, 0, 100000), publishedAt: row.publishedAt,
    imageType: 'RESULT', contentUrl: contentPath(mediaId, row.contentUrl) });
}
