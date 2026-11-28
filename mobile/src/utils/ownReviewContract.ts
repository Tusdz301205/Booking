import type { PurchasedBookingDetail, PurchasedBookingUnit } from '../types/bookingHistory';
import type { OwnBookingReview, OwnReview, OwnReviewUnit } from '../types/ownReviews';
import { catalogId, integer, invalidCatalog, record, requiredText, text } from './catalogContract';
import { purchasedBookingDetail } from './bookingHistoryContract';
import { ApiError } from './requestError';

const instant = (value: unknown): string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
};
const optionalName = (value: unknown) => value === null ? null : requiredText(value, 160);
const changed = (): never => { throw new ApiError('Lịch hẹn đã thay đổi. Vui lòng tải lại trước khi đánh giá.', 409); };

// Clone and validate before I/O so a caller cannot mutate the correlation proof
// while the GET is outstanding. No caller Staff ID becomes command authority.
export function ownReviewBooking(value: PurchasedBookingDetail): PurchasedBookingDetail {
  try { return purchasedBookingDetail(value); } catch { return invalidCatalog(400); }
}
export function ownReview(value: unknown, booking: PurchasedBookingDetail): OwnReview {
  const row = record(value), bookingId = catalogId(row.bookingId);
  if (bookingId !== booking.id || booking.status !== 'COMPLETED') changed();
  if (row.visibility !== 'PRIVATE' && row.visibility !== 'PUBLIC' || !Array.isArray(row.itemRatings) || row.itemRatings.length > 100) invalidCatalog();
  const createdAt = instant(row.createdAt), updatedAt = instant(row.updatedAt);
  if (updatedAt < createdAt) invalidCatalog();
  const purchased = new Map((booking.items as readonly PurchasedBookingUnit[]).map(unit => [unit.id, unit]));
  const itemRatings = row.itemRatings.map((value): OwnReviewUnit => {
    const item = record(value), bookingServiceId = catalogId(item.bookingServiceId), unit = purchased.get(bookingServiceId), service = record(item.bookingService), staffId = catalogId(item.staffId);
    const projected = Object.freeze({ serviceId: catalogId(service.serviceId), serviceNameSnapshot: requiredText(service.serviceNameSnapshot, 160),
      variantNameSnapshot: optionalName(service.variantNameSnapshot), comboNameSnapshot: optionalName(service.comboNameSnapshot),
      selectionOrder: integer(service.selectionOrder, 0, 99), unitOrdinal: integer(service.unitOrdinal, 0, 99) });
    if (!unit || staffId !== unit.staffId || Object.entries(projected).some(([key, value]) => unit[key as keyof typeof projected] !== value)) invalidCatalog();
    return Object.freeze({ bookingServiceId, staffId, rating: integer(item.rating, 1, 5), comment: text(item.comment, 4000, true), bookingService: projected });
  });
  if (new Set(itemRatings.map(unit => unit.bookingServiceId)).size !== itemRatings.length) invalidCatalog();
  // The server orders ratings by UUID. Display in purchased selection/unit order;
  // repeated Service/Staff IDs remain distinct BookingService units.
  itemRatings.sort((a, b) => a.bookingService.selectionOrder - b.bookingService.selectionOrder || a.bookingService.unitOrdinal - b.bookingService.unitOrdinal);
  if (row.photos !== undefined && (!Array.isArray(row.photos) || row.photos.length > 5)) invalidCatalog();
  const photos = (row.photos ?? []).map((value: unknown) => {
    const photo = record(value), id = catalogId(photo.id), mediaId = catalogId(photo.mediaId);
    if (photo.contentUrl !== `/api/v1/media/${mediaId}/content`) invalidCatalog();
    return Object.freeze({ id, mediaId, contentUrl: photo.contentUrl as string });
  });
  if (new Set(photos.map((photo: { id: string }) => photo.id)).size !== photos.length || new Set(photos.map((photo: { mediaId: string }) => photo.mediaId)).size !== photos.length) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), bookingId, rating: integer(row.rating, 1, 5), comment: text(row.comment, 4000, true),
    visibility: row.visibility, createdAt, updatedAt, photos: Object.freeze(photos), itemRatings: Object.freeze(itemRatings) });
}
export function ownBookingReview(value: unknown, booking: PurchasedBookingDetail): OwnBookingReview {
  const row = record(value), bookingId = catalogId(row.bookingId);
  if (bookingId !== booking.id) changed();
  if (typeof row.eligible !== 'boolean') invalidCatalog();
  const review = row.review === null ? null : ownReview(row.review, booking);
  if (row.eligible && booking.status !== 'COMPLETED') changed();
  if (row.eligible !== (booking.status === 'COMPLETED' && review === null)) invalidCatalog();
  return Object.freeze({ bookingId, eligible: row.eligible, review });
}
