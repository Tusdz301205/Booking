import { publicRequest, withQuery } from './client';
import type { PublicReviewKind, PublicReviewQuery } from '../types/publicReviews';
import { catalogId } from '../utils/catalogContract';
import { publicReviewKind, publicReviewPage, publicReviewQuery } from '../utils/publicReviewContract';

export const publicReviewsApi = Object.freeze({
  list: async (kind: PublicReviewKind, id: string, input: PublicReviewQuery = {}, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const target = publicReviewKind(kind), key = catalogId(id, 400), query = publicReviewQuery(input);
    return publicReviewPage(await publicRequest<unknown>(withQuery(`/reviews/${target}/${key}`, query), { signal: options.signal }), query, target, key);
  },
});
