import type { PurchasedBookingDetail } from '../types/bookingHistory';
import type { OwnReviewCreateBody, OwnReviewCreateReceipt } from '../types/ownReviewCreate';
import { catalogId, integer, invalidCatalog, record, text } from './catalogContract';
import { ownReview } from './ownReviewContract';

const comment = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') invalidCatalog();
  return text(value.normalize('NFC').trim(), 4000, true) || undefined;
};
const only = (row: Record<string, unknown>, keys: readonly string[]) => {
  if (Object.keys(row).some(key => !keys.includes(key))) invalidCatalog();
};
export function ownReviewCreateInput(value: unknown, booking: PurchasedBookingDetail): OwnReviewCreateBody {
  try {
    const row = record(value); only(row, ['rating', 'comment', 'itemRatings', 'photoIds']);
    if (row.photoIds !== undefined && (!Array.isArray(row.photoIds) || row.photoIds.length > 5)) invalidCatalog();
    const photoIds = row.photoIds === undefined ? undefined : Object.freeze(row.photoIds.map((id: unknown) => catalogId(id)));
    if (photoIds && new Set(photoIds).size !== photoIds.length) invalidCatalog();
    if (booking.status !== 'COMPLETED' || !Array.isArray(row.itemRatings) || row.itemRatings.length < 1 || row.itemRatings.length > 100 || row.itemRatings.length !== booking.items.length) invalidCatalog();
    const rating = integer(row.rating, 1, 5), overall = comment(row.comment);
    const units = row.itemRatings.map(value => {
      const unit = record(value); only(unit, ['bookingServiceId', 'rating', 'comment']); const message = comment(unit.comment);
      return Object.freeze({ bookingServiceId: catalogId(unit.bookingServiceId), rating: integer(unit.rating, 1, 5), ...(message === undefined ? {} : { comment: message }) });
    });
    const byId = new Map(units.map(unit => [unit.bookingServiceId, unit]));
    if (byId.size !== units.length || booking.items.some(unit => !byId.has(unit.id))) invalidCatalog();
    return Object.freeze({ bookingId: booking.id, rating, ...(photoIds === undefined ? {} : { photoIds }), ...(overall === undefined ? {} : { comment: overall }), itemRatings: Object.freeze(booking.items.map(unit => byId.get(unit.id)!)) });
  } catch { return invalidCatalog(400); }
}
export function ownReviewCreateReceipt(value: unknown, booking: PurchasedBookingDetail, body: OwnReviewCreateBody): OwnReviewCreateReceipt {
  const result = ownReview(value, booking), expected = new Map(body.itemRatings.map(unit => [unit.bookingServiceId, unit]));
  if (result.photos.length !== (body.photoIds?.length ?? 0) || result.photos.some((photo, index) => photo.id !== body.photoIds?.[index])) invalidCatalog();
  if (result.rating !== body.rating || result.comment !== (body.comment ?? null) || result.itemRatings.length !== expected.size
    || result.itemRatings.some(unit => { const sent = expected.get(unit.bookingServiceId); return !sent || unit.rating !== sent.rating || unit.comment !== (sent.comment ?? null); })) invalidCatalog();
  return result;
}
