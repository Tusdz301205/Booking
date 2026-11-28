import type { PublicPricePreview } from '../types/pricePreview';
import type { PublicPromotion } from '../types/promotions';

// Discovery offers are candidates. Only the server's quote proves a discount.
export function appliedBookingPromotions(quote: PublicPricePreview | undefined) {
  const programs = new Map<string, { id: string; name: string }>();
  for (const item of quote?.items ?? []) {
    if (item.promotionId && item.promotionNameSnapshot) programs.set(item.promotionId, { id: item.promotionId, name: item.promotionNameSnapshot });
  }
  return [...programs.values()];
}
export function automaticOfferMatches(offer: PublicPromotion, quote: PublicPricePreview) {
  return offer.autoApply && (offer.targetMode === 'ALL' || quote.items.some(item =>
    offer.serviceTargets.some(target => target.id === item.serviceId) || Boolean(item.comboId && offer.comboTargets.some(target => target.id === item.comboId))));
}
export function quoteContainsOffer(offer: PublicPromotion, quote: PublicPricePreview) {
  return quote.items.some(item => item.promotionId === offer.id && item.promotionTypeSnapshot === offer.type && Number(item.promotionValueSnapshot) === Number(offer.value));
}
