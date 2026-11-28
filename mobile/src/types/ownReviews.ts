import type { PurchasedBookingName } from './bookings';

export type OwnReviewUnit = Readonly<{
  bookingServiceId: string; staffId: string; rating: number; comment: string | null;
  bookingService: Readonly<Pick<PurchasedBookingName, 'serviceId' | 'serviceNameSnapshot' | 'variantNameSnapshot' | 'comboNameSnapshot' | 'selectionOrder' | 'unitOrdinal'>>;
}>;
export type OwnReviewPhoto = Readonly<{ id: string; mediaId: string; contentUrl: string }>;
export type OwnReview = Readonly<{
  id: string; bookingId: string; rating: number; comment: string | null; visibility: 'PRIVATE' | 'PUBLIC';
  createdAt: string; updatedAt: string; itemRatings: readonly OwnReviewUnit[]; photos: readonly OwnReviewPhoto[];
}>;
// Private read facts only. This receipt neither authorizes a POST nor proves
// that an ambiguous earlier POST failed. The command must reconcile separately.
export type OwnBookingReview = Readonly<{ bookingId: string; eligible: boolean; review: OwnReview | null }>;
