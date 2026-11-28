import type { PublicReview, PublicReviewKind, PublicReviewPage, PublicReviewUnit } from '../types/publicReviews';
import type { CatalogQuery } from './catalogContract';
import { catalogId, catalogPage, catalogQuery, integer, invalidCatalog, record, requiredText, sameId, text } from './catalogContract';

export function publicReviewKind(value: unknown): PublicReviewKind {
  if (value !== 'business' && value !== 'service' && value !== 'staff') invalidCatalog(400);
  return value;
}
export function publicReviewQuery(input: unknown): CatalogQuery {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalidCatalog(400);
  const row = input as Record<string, unknown>;
  if (Object.keys(row).some(key => key !== 'page' && key !== 'limit' && key !== 'rating')) invalidCatalog(400);
  const rating = Object.prototype.hasOwnProperty.call(row, 'rating') ? row.rating : undefined;
  const rest = { ...row }; delete rest.rating;
  const query = catalogQuery(rest, [], 120, false, false);
  if (rating === undefined) return query;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) invalidCatalog(400);
  return Object.freeze({ ...query, rating });
}
const optionalName = (value: unknown) => value === null ? null : requiredText(value, 160);
function unit(value: unknown, kind: PublicReviewKind, targetId: string): PublicReviewUnit {
  const row = record(value), staff = record(row.staff), service = record(row.service);
  const staffId = catalogId(staff.id), serviceId = catalogId(service.serviceId);
  if (kind === 'service') sameId(serviceId, targetId);
  if (kind === 'staff') sameId(staffId, targetId);
  return Object.freeze({ rating: integer(row.rating, 1, 5), comment: text(row.comment, 4000, true),
    staff: Object.freeze({ id: staffId, name: requiredText(staff.name, 120) }),
    service: Object.freeze({ serviceId, serviceNameSnapshot: requiredText(service.serviceNameSnapshot, 160), variantNameSnapshot: optionalName(service.variantNameSnapshot),
      comboNameSnapshot: optionalName(service.comboNameSnapshot), selectionOrder: integer(service.selectionOrder, 0, 99), unitOrdinal: integer(service.unitOrdinal, 0, 99) }) });
}
function review(value: unknown, kind: PublicReviewKind, targetId: string, query: CatalogQuery): PublicReview {
  const row = record(value), rating = integer(row.rating, 1, 5);
  if (query.rating !== undefined && rating !== query.rating) invalidCatalog();
  if (typeof row.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.createdAt)
    || !Number.isFinite(Date.parse(row.createdAt)) || new Date(row.createdAt).toISOString() !== row.createdAt
    || !Array.isArray(row.itemRatings) || row.itemRatings.length > 100 || (kind !== 'business' && row.itemRatings.length === 0)) invalidCatalog();
  const items = row.itemRatings.map(value => unit(value, kind, targetId));
  if (new Set(items.map(item => `${item.service.selectionOrder}:${item.service.unitOrdinal}`)).size !== items.length) invalidCatalog();
  if (row.photos !== undefined && (!Array.isArray(row.photos) || row.photos.length > 5)) invalidCatalog();
  const photos = (row.photos ?? []).map((value: unknown) => {
    const photo = record(value), id = catalogId(photo.id), mediaId = catalogId(photo.mediaId);
    if (photo.contentUrl !== `/api/v1/media/public/${mediaId}`) invalidCatalog();
    return Object.freeze({ id, mediaId, contentUrl: photo.contentUrl as string });
  });
  if (new Set(photos.map((photo: { id: string }) => photo.id)).size !== photos.length || new Set(photos.map((photo: { mediaId: string }) => photo.mediaId)).size !== photos.length) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), photos: Object.freeze(photos), rating, comment: text(row.comment, 4000, true), createdAt: row.createdAt, customerName: requiredText(row.customerName, 120), itemRatings: Object.freeze(items) });
}
function average(value: unknown, count: number): number | null {
  if (!count) { if (value !== null) invalidCatalog(); return null; }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 5) invalidCatalog();
  return value;
}
export function publicReviewPage(value: unknown, query: CatalogQuery, kind: PublicReviewKind, targetId: string): PublicReviewPage {
  const page = catalogPage(value, query, raw => review(raw, kind, targetId, query)), raw = record(record(value).metrics);
  const reviewCount = integer(raw.reviewCount, 0, Number.MAX_SAFE_INTEGER), ratedUnitCount = integer(raw.ratedUnitCount, 0, Number.MAX_SAFE_INTEGER);
  const overallRatingAverage = average(raw.overallRatingAverage, reviewCount), unitRatingAverage = average(raw.unitRatingAverage, ratedUnitCount);
  const units = page.items.flatMap(item => item.itemRatings);
  if (reviewCount !== page.total || page.items.length !== Math.min(page.limit, Math.max(0, page.total - (page.page - 1) * page.limit))
    || ratedUnitCount < units.length || (!reviewCount && ratedUnitCount !== 0) || (kind !== 'business' && ratedUnitCount < reviewCount)
    || (query.rating !== undefined && reviewCount > 0 && overallRatingAverage !== query.rating)) invalidCatalog();
  if (page.items.length > 0 && page.items.length === reviewCount && Math.abs(overallRatingAverage! - page.items.reduce((sum, item) => sum + item.rating, 0) / reviewCount) > 1e-9) invalidCatalog();
  if (units.length > 0 && units.length === ratedUnitCount && Math.abs(unitRatingAverage! - units.reduce((sum, item) => sum + item.rating, 0) / ratedUnitCount) > 1e-9) invalidCatalog();
  return Object.freeze({ ...page, metrics: Object.freeze({ reviewCount, overallRatingAverage, ratedUnitCount, unitRatingAverage }) });
}
