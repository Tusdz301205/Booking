import type { OwnReviewCreateInput } from '../types/ownReviewCreate';
import { catalogId, integer, text } from './catalogContract';

export interface ReviewServiceLine {
  readonly id: string;
  readonly serviceName: string;
  readonly staffId: string;
  readonly staffName: string;
}
export type ServiceReviewDrafts = Record<string, { rating: number; comment: string }>;
// All units of the completed aggregate were purchased. No per-unit execution
// status or caller-selected Staff becomes eligibility/command authority.
export function reviewableServices(items: readonly ReviewServiceLine[]): readonly ReviewServiceLine[] { return items; }
export function createServiceReviewDrafts(items: readonly ReviewServiceLine[]): ServiceReviewDrafts {
  return Object.fromEntries(items.map(item => [item.id, { rating: 0, comment: '' }]));
}
export function buildReviewInput(overallRating: number, comment: string, items: readonly ReviewServiceLine[], drafts: ServiceReviewDrafts = {}, minLength = 0, photoIds: readonly string[] = []): OwnReviewCreateInput | null {
  try {
    if (!Number.isSafeInteger(minLength) || minLength < 0 || minLength > 4000 || !items.length || items.length > 100 || typeof comment !== 'string') return null;
    const message = comment.normalize('NFC').trim(); text(message, 4000, true);
    if (Array.from(message).length < minLength || Object.keys(drafts).length !== items.length || new Set(items.map(item => item.id)).size !== items.length) return null;
    const itemRatings = items.map(item => {
      const draft = drafts[item.id]; if (!draft || typeof draft.comment !== 'string') throw Error();
      const message = draft.comment.normalize('NFC').trim(); text(message, 4000, true);
      return Object.freeze({ bookingServiceId: catalogId(item.id), rating: integer(draft.rating, 1, 5), ...(message ? { comment: message } : {}) });
    });
    if (!Array.isArray(photoIds) || photoIds.length > 5) return null;
    const photos = photoIds.map(id => catalogId(id)); if (new Set(photos).size !== photos.length) return null;
    return Object.freeze({ ...(photos.length ? { photoIds: Object.freeze(photos) } : {}), rating: integer(overallRating, 1, 5), ...(message ? { comment: message } : {}), itemRatings: Object.freeze(itemRatings) });
  } catch { return null; }
}
