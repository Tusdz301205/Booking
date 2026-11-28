import type { OwnReviewPhoto } from './ownReviews';
import type { PublicPage, PageQuery } from './catalog';

export type PublicReviewKind = 'business' | 'service' | 'staff';
export type PublicReviewQuery = PageQuery & Readonly<{ rating?: number }>;
export type PublicReviewUnit = Readonly<{
  rating: number; comment: string | null;
  staff: Readonly<{ id: string; name: string }>;
  service: Readonly<{ serviceId: string; serviceNameSnapshot: string; variantNameSnapshot: string | null; comboNameSnapshot: string | null; selectionOrder: number; unitOrdinal: number }>;
}>;
export type PublicReview = Readonly<{
  id: string; rating: number; comment: string | null; createdAt: string; customerName: string;
  photos: readonly OwnReviewPhoto[];
  itemRatings: readonly PublicReviewUnit[];
}>;
export type PublicReviewMetrics = Readonly<{
  reviewCount: number; overallRatingAverage: number | null;
  ratedUnitCount: number; unitRatingAverage: number | null;
}>;
export type PublicReviewPage = PublicPage<PublicReview> & Readonly<{ metrics: PublicReviewMetrics }>;
