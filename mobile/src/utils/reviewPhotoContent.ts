import { API_BASE_URL } from '../config/api';
import { catalogId, invalidCatalog } from './catalogContract';
export function reviewPhotoUri(mediaId: string, contentUrl: unknown): string {
  const id = catalogId(mediaId);
  if (contentUrl !== `/api/v1/media/${id}/content`) invalidCatalog();
  const base = new URL(API_BASE_URL), uri = new URL(API_BASE_URL.replace(/\/$/, '') + `/media/${id}/content`);
  if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash || uri.origin !== base.origin) invalidCatalog();
  return uri.href;
}
