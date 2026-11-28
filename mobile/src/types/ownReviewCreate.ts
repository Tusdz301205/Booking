import type { OwnReview } from './ownReviews';

export type OwnReviewCreateUnit = Readonly<{ bookingServiceId: string; rating: number; comment?: string | null }>;
export type OwnReviewCreateInput = Readonly<{ rating: number; comment?: string | null; itemRatings: readonly OwnReviewCreateUnit[]; photoIds?: readonly string[] }>;
export type OwnReviewCreateBody = OwnReviewCreateInput & Readonly<{ bookingId: string }>;
// Opaque at runtime: only prepare() can issue a usable attempt. There is no
// idempotency key on this endpoint; a Booking has one unique persisted Review.
export type OwnReviewCreateAttempt = Readonly<{ ownerUserId: string; bookingId: string; input: OwnReviewCreateBody }>;
export type OwnReviewCreateReceipt = OwnReview;
export type OwnReviewCreateOutcome = 'NOT_SENT' | 'REJECTED' | 'UNKNOWN';
